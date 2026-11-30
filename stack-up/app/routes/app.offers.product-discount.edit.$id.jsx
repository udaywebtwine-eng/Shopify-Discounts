import { useState, useMemo, useEffect } from "react";
import {
  useLoaderData,
  useActionData,
  useNavigation,
  useSubmit,
  redirect,
} from "react-router";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  getShopTimezone,
  formatTime12h,
  getTimezoneAbbr,
  generateTimeOptions,
  dateToShopISO,
  formatDateInShopTimezone,
  formatTimeInShopTimezone,
  computeOfferStatus,
  setShopTimezoneCache,
} from "../utils/timezone";
import { ensureMasterDiscounts } from "../utils/masterDiscount.server";
import {
  getProductDiscountConfiguration,
  syncAllActiveProductDiscountOffersToShopMetafield,
} from "../utils/productDiscountMetafields.server";
import {
  getActiveProductDiscountConflicts,
  checkProductDiscountConflicts,
} from "../utils/productConflicts.server";
import { getProductDiscountConflictBanner } from "../utils/productDiscountConstants";

export const loader = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const cleanShop = shop.replace(".myshopify.com", "");
  const numericId = params.id;

  const offer = await prisma.offer.findFirst({
    where: {
      numericId,
      type: "PRODUCT_DISCOUNT",
      OR: [{ shop }, { shop: cleanShop }, { shop: `${cleanShop}.myshopify.com` }],
    },
  });

  if (!offer) {
    throw new Response("Product Discount offer not found", { status: 404 });
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);

  let shopCurrency = "USD";
  try {
    const res = await admin.graphql(
      `#graphql
      query GetCurrency {
        shop {
          currencyCode
        }
      }`
    );
    const json = await res.json();
    shopCurrency = json.data?.shop?.currencyCode || "USD";
  } catch (err) {
    console.warn("[ProductDiscountEdit:Loader] Failed to fetch currency:", err);
  }

  const cfg = getProductDiscountConfiguration(offer);
  const startDateStr = formatDateInShopTimezone(offer.startsAt, shopTimezone);
  const startTimeStr = formatTimeInShopTimezone(offer.startsAt, shopTimezone, "00:00:00");
  const endDateStr = offer.endsAt ? formatDateInShopTimezone(offer.endsAt, shopTimezone) : startDateStr;
  const endTimeStr = offer.endsAt ? formatTimeInShopTimezone(offer.endsAt, shopTimezone, "23:59:59") : "23:59:59";

  const conflictData = await getActiveProductDiscountConflicts({
    shop,
    excludeNumericId: numericId,
  });

  return {
    offer: {
      id: offer.id,
      numericId: offer.numericId,
      title: offer.title,
      status: offer.status,
      combinesWithOrder: Boolean(offer.combinesWithOrder),
      combinesWithProduct: Boolean(offer.combinesWithProduct),
      combinesWithShipping: Boolean(offer.combinesWithShipping),
      discountType: cfg.discountType || "PERCENTAGE",
      discountValue: String(cfg.discountValue ?? offer.percentage ?? 0),
      maxCap: cfg.maxCap ? String(cfg.maxCap) : "",
      hasMaxCap: Boolean(cfg.maxCap),
      applyTo: cfg.applyTo || "ALL",
      products: Array.isArray(cfg.products) ? cfg.products : [],
      collections: Array.isArray(cfg.collections) ? cfg.collections : [],
      excludedProductIds: Array.isArray(cfg.excludedProductIds) ? cfg.excludedProductIds : [],
      showAnnouncementBar: cfg.showAnnouncementBar !== false,
      announcementText: cfg.announcementText || "",
      announcementPages: cfg.announcementPages || "ALL",
      startsAtDate: startDateStr,
      startsAtTime: startTimeStr,
      hasEndDate: Boolean(offer.endsAt),
      endsAtDate: endDateStr,
      endsAtTime: endTimeStr,
    },
    shopTimezone,
    timezoneAbbr,
    shopCurrency,
    conflictData,
  };
};

export const action = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const cleanShop = shop.replace(".myshopify.com", "");
  const numericId = params.id;
  const formData = await request.formData();
  const intent = formData.get("intent");

  const existing = await prisma.offer.findFirst({
    where: {
      numericId,
      type: "PRODUCT_DISCOUNT",
      OR: [{ shop }, { shop: cleanShop }, { shop: `${cleanShop}.myshopify.com` }],
    },
  });

  if (!existing) {
    return { error: "Offer not found." };
  }

  if (intent === "delete") {
    await prisma.offer.delete({ where: { id: existing.id } });
    await syncAllActiveProductDiscountOffersToShopMetafield(admin);
    return redirect("/app/offers");
  }

  if (intent === "toggleStatus") {
    const nextStatus = existing.status === "ACTIVE" ? "DEACTIVATED" : "ACTIVE";
    if (nextStatus === "ACTIVE") {
      const existingCfg = getProductDiscountConfiguration(existing);
      const conflictCheck = await checkProductDiscountConflicts({
        shop,
        admin,
        applyTo: existingCfg.applyTo || "ALL",
        products: existingCfg.products || [],
        collections: existingCfg.collections || [],
        excludedProductIds: existingCfg.excludedProductIds || [],
        excludeNumericId: numericId,
      });
      if (conflictCheck.hasConflict) {
        return { error: conflictCheck.error };
      }
    }
    await prisma.offer.update({
      where: { id: existing.id },
      data: { status: nextStatus },
    });
    await syncAllActiveProductDiscountOffersToShopMetafield(admin);
    return { success: true, toggledStatus: nextStatus };
  }

  const title = (formData.get("title") || "").trim();
  const discountType = formData.get("discountType") === "FIXED" ? "FIXED" : "PERCENTAGE";
  const rawVal = parseFloat(formData.get("discountValue") || "0");
  const discountValue =
    discountType === "PERCENTAGE"
      ? Math.min(100, Math.max(0, Number.isFinite(rawVal) ? rawVal : 0))
      : Math.max(0, Number.isFinite(rawVal) ? rawVal : 0);

  const hasMaxCap = formData.get("hasMaxCap") === "true";
  const rawMaxCap = parseFloat(formData.get("maxCap") || "0");
  const maxCap = hasMaxCap && Number.isFinite(rawMaxCap) && rawMaxCap > 0 ? rawMaxCap : null;

  const applyTo = ["ALL", "COLLECTIONS", "PRODUCTS"].includes(formData.get("applyTo"))
    ? formData.get("applyTo")
    : "ALL";

  let products = [];
  let collections = [];
  let excludedProductIds = [];
  try {
    products = JSON.parse(formData.get("products") || "[]");
  } catch {
    products = [];
  }
  try {
    collections = JSON.parse(formData.get("collections") || "[]");
  } catch {
    collections = [];
  }
  try {
    excludedProductIds = JSON.parse(formData.get("excludedProductIds") || "[]");
  } catch {
    excludedProductIds = [];
  }

  const startsAtDate = (formData.get("startsAtDate") || "").trim();
  const startsAtTime = (formData.get("startsAtTime") || "00:00:00").trim();
  const hasEndDate = formData.get("hasEndDate") === "true";
  const endsAtDate = hasEndDate ? (formData.get("endsAtDate") || "").trim() : null;
  const endsAtTime = hasEndDate ? (formData.get("endsAtTime") || "23:59:59").trim() : null;

  const showAnnouncementBar = formData.get("showAnnouncementBar") !== "false";
  const announcementText = (formData.get("announcementText") || "").trim();
  const announcementPages = formData.get("announcementPages") === "TARGET" ? "TARGET" : "ALL";

  const combinesWithOrder = existing.combinesWithOrder;
  const combinesWithProduct = existing.combinesWithProduct;
  const combinesWithShipping = existing.combinesWithShipping;

  if (!title) return { error: "Please enter an offer title." };
  if (discountValue <= 0) return { error: "Discount value must be greater than 0." };
  if (applyTo === "PRODUCTS" && products.length === 0) {
    return { error: "Please select at least 1 product." };
  }
  if (applyTo === "COLLECTIONS" && collections.length === 0) {
    return { error: "Please select at least 1 collection." };
  }
  if (!startsAtDate) return { error: "Please select a start date." };
  if (hasEndDate && !endsAtDate) return { error: "Please select an end date." };
  if (hasEndDate && endsAtDate && startsAtDate) {
    if (endsAtDate < startsAtDate) return { error: "End date must be on or after start date." };
    if (endsAtDate === startsAtDate && endsAtTime <= startsAtTime) {
      return { error: "End time must be after start time on the same day." };
    }
  }

  try {
    const shopTimezone = await getShopTimezone(admin, shop);
    const effectiveStartsAt = new Date(dateToShopISO(startsAtDate, startsAtTime, shopTimezone));
    const effectiveEndsAt =
      hasEndDate && endsAtDate
        ? new Date(dateToShopISO(endsAtDate, endsAtTime, shopTimezone))
        : null;

    const status = computeOfferStatus({
      startsAt: effectiveStartsAt,
      endsAt: effectiveEndsAt,
      status: formData.get("status") === "DEACTIVATED" ? "DEACTIVATED" : "ACTIVE",
    });

    if (status !== "DEACTIVATED") {
      const conflictCheck = await checkProductDiscountConflicts({
        shop,
        admin,
        applyTo,
        products,
        collections,
        excludedProductIds,
        excludeNumericId: numericId,
      });
      if (conflictCheck.hasConflict) {
        return { error: conflictCheck.error };
      }
    }

    const configuration = {
      discountType,
      discountValue,
      maxCap,
      applyTo,
      products,
      collections,
      excludedProductIds,
      showAnnouncementBar,
      announcementText,
      announcementPages,
    };

    await prisma.offer.update({
      where: { id: existing.id },
      data: {
        title,
        percentage: discountType === "PERCENTAGE" ? discountValue : 0,
        status,
        combinesWithOrder,
        combinesWithProduct,
        combinesWithShipping,
        startsAt: effectiveStartsAt,
        endsAt: effectiveEndsAt,
        configuration: JSON.stringify(configuration),
      },
    });

    await syncAllActiveProductDiscountOffersToShopMetafield(admin);
    await ensureMasterDiscounts(admin).catch(() => {});

    return { success: true };
  } catch (err) {
    console.error("[ProductDiscountEdit:Action] Error:", err);
    return { error: `Failed to update offer: ${err.message}` };
  }
};

export default function ProductDiscountEdit() {
  const { offer, shopTimezone, timezoneAbbr, shopCurrency, conflictData } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const submit = useSubmit();
  const shopify = useAppBridge();

  const [isSaving, setIsSaving] = useState(false);
  const isRedirecting =
    navigation.state === "loading" && !navigation.location?.pathname?.includes("/edit/");
  const isSubmitting =
    (isSaving ||
      navigation.state === "submitting" ||
      (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post")) &&
    !isRedirecting;
  const timeOptions = useMemo(() => generateTimeOptions(), []);

  const [title, setTitle] = useState(offer.title);
  const [discountType, setDiscountType] = useState(offer.discountType);
  const [discountValue, setDiscountValue] = useState(offer.discountValue);
  const [hasMaxCap, setHasMaxCap] = useState(offer.hasMaxCap);
  const [maxCap, setMaxCap] = useState(offer.maxCap);
  const [applyTo, setApplyTo] = useState(offer.applyTo);
  const [selectedProducts, setSelectedProducts] = useState(offer.products);
  const [selectedCollections, setSelectedCollections] = useState(offer.collections);
  const [excludedProducts, setExcludedProducts] = useState(offer.excludedProductIds);

  const [startsAtDate, setStartsAtDate] = useState(offer.startsAtDate);
  const [startsAtTime, setStartsAtTime] = useState(offer.startsAtTime);
  const [hasEndDate, setHasEndDate] = useState(offer.hasEndDate);
  const [endsAtDate, setEndsAtDate] = useState(offer.endsAtDate);
  const [endsAtTime, setEndsAtTime] = useState(offer.endsAtTime);

  const [showAnnouncementBar, setShowAnnouncementBar] = useState(offer.showAnnouncementBar);
  const [announcementText, setAnnouncementText] = useState(offer.announcementText);
  const [announcementPages, setAnnouncementPages] = useState(offer.announcementPages);

  const [status, setStatus] = useState(offer.status);

  const conflictBanner = useMemo(
    () =>
      getProductDiscountConflictBanner({
        status,
        applyTo,
        selectedProducts,
        selectedCollections,
        excludedProducts,
        conflictData,
      }),
    [status, applyTo, selectedProducts, selectedCollections, excludedProducts, conflictData]
  );

  useEffect(() => {
    setTitle(offer.title);
    setDiscountType(offer.discountType);
    setDiscountValue(offer.discountValue);
    setHasMaxCap(offer.hasMaxCap);
    setMaxCap(offer.maxCap);
    setApplyTo(offer.applyTo);
    setSelectedProducts(offer.products);
    setSelectedCollections(offer.collections);
    setExcludedProducts(offer.excludedProductIds);
    setStartsAtDate(offer.startsAtDate);
    setStartsAtTime(offer.startsAtTime);
    setHasEndDate(offer.hasEndDate);
    setEndsAtDate(offer.endsAtDate);
    setEndsAtTime(offer.endsAtTime);
    setShowAnnouncementBar(offer.showAnnouncementBar);
    setAnnouncementText(offer.announcementText);
    setAnnouncementPages(offer.announcementPages);
    setStatus(offer.status);
  }, [offer]);

  const isDirty = useMemo(() => {
    return (
      title !== offer.title ||
      discountType !== offer.discountType ||
      String(discountValue) !== String(offer.discountValue) ||
      hasMaxCap !== offer.hasMaxCap ||
      String(maxCap) !== String(offer.maxCap) ||
      applyTo !== offer.applyTo ||
      JSON.stringify(selectedProducts) !== JSON.stringify(offer.products) ||
      JSON.stringify(selectedCollections) !== JSON.stringify(offer.collections) ||
      JSON.stringify(excludedProducts) !== JSON.stringify(offer.excludedProductIds) ||
      startsAtDate !== offer.startsAtDate ||
      startsAtTime !== offer.startsAtTime ||
      hasEndDate !== offer.hasEndDate ||
      endsAtDate !== offer.endsAtDate ||
      endsAtTime !== offer.endsAtTime ||
      showAnnouncementBar !== offer.showAnnouncementBar ||
      announcementText !== offer.announcementText ||
      announcementPages !== offer.announcementPages ||
      status !== offer.status
    );
  }, [
    title, discountType, discountValue, hasMaxCap, maxCap, applyTo,
    selectedProducts, selectedCollections, excludedProducts,
    startsAtDate, startsAtTime, hasEndDate, endsAtDate, endsAtTime,
    showAnnouncementBar, announcementText, announcementPages,
    status, offer,
  ]);

  const showSaveBar = (isDirty || isSubmitting) && !isRedirecting;

  useEffect(() => {
    if (isRedirecting) {
      setIsSaving(false);
      shopify.saveBar?.hide("edit-product-discount-save-bar");
    }
  }, [isRedirecting, shopify]);

  useEffect(() => {
    if (actionData?.success) {
      setIsSaving(false);
      shopify.toast.show("Product Discount updated!");
      shopify.saveBar?.hide("edit-product-discount-save-bar");
      if (actionData.toggledStatus) setStatus(actionData.toggledStatus);
    } else if (actionData?.error) {
      setIsSaving(false);
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  const handleDiscard = () => {
    setTitle(offer.title);
    setDiscountType(offer.discountType);
    setDiscountValue(offer.discountValue);
    setHasMaxCap(offer.hasMaxCap);
    setMaxCap(offer.maxCap);
    setApplyTo(offer.applyTo);
    setSelectedProducts(offer.products);
    setSelectedCollections(offer.collections);
    setExcludedProducts(offer.excludedProductIds);
    setStartsAtDate(offer.startsAtDate);
    setStartsAtTime(offer.startsAtTime);
    setHasEndDate(offer.hasEndDate);
    setEndsAtDate(offer.endsAtDate);
    setEndsAtTime(offer.endsAtTime);
    setShowAnnouncementBar(offer.showAnnouncementBar);
    setAnnouncementText(offer.announcementText);
    setAnnouncementPages(offer.announcementPages);
    setStatus(offer.status);
    shopify.saveBar?.hide("edit-product-discount-save-bar");
  };

  const handlePickProducts = async (target) => {
    try {
      const current = target === "exclude" ? excludedProducts : selectedProducts;
      const picked = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        selectionIds: current.map((p) => ({ id: p.id })),
      });
      if (picked) {
        const mapped = picked.map((p) => ({
          id: p.id,
          title: p.title,
          handle: p.handle,
          image: p.images?.[0]?.originalSrc || "",
          price: p.variants?.[0]?.price ? `${shopCurrency} ${p.variants[0].price}` : "",
        }));
        if (target === "exclude") setExcludedProducts(mapped);
        else setSelectedProducts(mapped);
      }
    } catch {
      // Picker cancelled
    }
  };

  const handlePickCollections = async () => {
    try {
      const picked = await shopify.resourcePicker({
        type: "collection",
        multiple: true,
        selectionIds: selectedCollections.map((c) => ({ id: c.id })),
      });
      if (picked) {
        setSelectedCollections(
          picked.map((c) => ({
            id: c.id,
            title: c.title,
            handle: c.handle,
            image: c.image?.originalSrc || "",
          }))
        );
      }
    } catch {
      // Picker cancelled
    }
  };

  const handleSave = () => {
    if (conflictBanner) {
      shopify.toast?.show(conflictBanner.message, { isError: true });
      return;
    }
    setIsSaving(true);
    const fd = new FormData();
    fd.append("title", title.trim());
    fd.append("discountType", discountType);
    fd.append("discountValue", String(discountValue));
    fd.append("hasMaxCap", String(hasMaxCap));
    fd.append("maxCap", String(maxCap || ""));
    fd.append("applyTo", applyTo);
    fd.append("products", JSON.stringify(selectedProducts));
    fd.append("collections", JSON.stringify(selectedCollections));
    fd.append("excludedProductIds", JSON.stringify(excludedProducts));
    fd.append("startsAtDate", startsAtDate);
    fd.append("startsAtTime", startsAtTime);
    fd.append("hasEndDate", String(hasEndDate));
    fd.append("endsAtDate", endsAtDate);
    fd.append("endsAtTime", endsAtTime);
    fd.append("showAnnouncementBar", String(showAnnouncementBar));
    fd.append("announcementText", announcementText);
    fd.append("announcementPages", announcementPages);
    fd.append("status", status);
    submit(fd, { method: "post" });
  };

  const handleToggleStatus = () => {
    setIsSaving(true);
    const fd = new FormData();
    fd.append("intent", "toggleStatus");
    submit(fd, { method: "post" });
  };

  const handleDelete = () => {
    setIsSaving(true);
    const fd = new FormData();
    fd.append("intent", "delete");
    submit(fd, { method: "post" });
  };

  const discountLabel =
    discountType === "PERCENTAGE"
      ? `${discountValue || 0}% OFF`
      : `${shopCurrency} ${discountValue || 0} OFF each`;

  return (
    <s-page heading={`Edit: ${offer.title}`}>
      <s-link slot="breadcrumb-actions" href="/app/offers">
        All Discounts
      </s-link>

      <s-button
        slot="secondary-actions"
        onClick={handleToggleStatus}
        disabled={isSubmitting}
      >
        {status === "ACTIVE" ? "Deactivate" : "Activate"}
      </s-button>
      <s-button
        slot="secondary-actions"
        tone="critical"
        commandFor="delete-offer-modal"
        command="--show"
        disabled={isSubmitting}
      >
        Delete Offer
      </s-button>

      <s-modal id="delete-offer-modal" heading="Delete Product Discount?">
        <s-paragraph>
          Are you sure you want to delete <strong>{offer.title}</strong>? This action cannot be undone.
        </s-paragraph>
        <s-button
          slot="primary-action"
          tone="critical"
          onClick={handleDelete}
          loading={isSubmitting ? "" : undefined}
        >
          Delete
        </s-button>
        <s-button
          slot="secondary-actions"
          commandFor="delete-offer-modal"
          command="--hide"
          disabled={isSubmitting}
        >
          Cancel
        </s-button>
      </s-modal>

      <SaveBar id="edit-product-discount-save-bar" open={showSaveBar}>
        <button
          type="button"
          variant="primary"
          onClick={handleSave}
          loading={isSubmitting ? "" : undefined}
          disabled={isSubmitting}
        >
          Save
        </button>
        <button
          type="button"
          onClick={handleDiscard}
          disabled={isSubmitting}
        >
          Discard
        </button>
      </SaveBar>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSave();
        }}
      >
        <s-stack gap="base">
          {conflictBanner && (
            <s-banner
              tone="critical"
              heading={conflictBanner.heading}
              dismissible
            >
              <s-paragraph>{conflictBanner.message}</s-paragraph>
              {conflictBanner.url && (
                <s-button slot="secondary-actions" href={conflictBanner.url}>
                  View conflicting offer
                </s-button>
              )}
            </s-banner>
          )}
          {actionData?.error && (
            <s-banner tone="critical" heading="Validation Error">
              <s-paragraph>{actionData.error}</s-paragraph>
            </s-banner>
          )}
          <s-section heading="Offer details">
            <s-grid gridTemplateColumns="repeat(10, 1fr)" gap="small">
              <s-grid-item gridColumn="span 10">
                <s-text-field
                  label="Discount title (Internal & Checkout)"
                  value={title}
                  onInput={(e) => setTitle(e.target.value)}
                  required
                />
              </s-grid-item>
              <s-grid-item gridColumn="span 5">
                <s-select
                  label="Discount Type"
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value)}
                >
                  <s-option value="PERCENTAGE">Percentage (%)</s-option>
                  <s-option value="FIXED">Fixed Amount ({shopCurrency})</s-option>
                </s-select>
              </s-grid-item>
              <s-grid-item gridColumn="span 5">
                <s-text-field
                  label={discountType === "PERCENTAGE" ? "Discount (%)" : `Discount (${shopCurrency} per item)`}
                  type="number"
                  value={discountValue}
                  onInput={(e) => setDiscountValue(e.target.value)}
                />
              </s-grid-item>
              <s-grid-item gridColumn="span 10">
                <s-checkbox
                  label="Set maximum discount cap"
                  checked={hasMaxCap}
                  onChange={(e) => setHasMaxCap(e.target.checked)}
                />
              </s-grid-item>
              {hasMaxCap && (
                <s-grid-item gridColumn="span 10">
                  <s-text-field
                    label={`Maximum Discount Cap (${shopCurrency})`}
                    type="number"
                    value={maxCap}
                    onInput={(e) => setMaxCap(e.target.value)}
                  />
                </s-grid-item>
              )}
            </s-grid>
          </s-section>

          <s-section heading="Applies to & exclusions">
            <s-stack gap="base">
              <s-select
                label="Apply discount to"
                value={applyTo}
                onChange={(e) => setApplyTo(e.target.value)}
              >
                <s-option value="ALL">Entire Store (All Products)</s-option>
                <s-option value="COLLECTIONS">Specific Collections</s-option>
                <s-option value="PRODUCTS">Specific Products</s-option>
              </s-select>

              {applyTo === "PRODUCTS" && (
                <s-stack gap="base">
                  <s-stack
                    background="subdued"
                    padding="small"
                    borderRadius="base"
                    direction="inline"
                    justifyContent="space-between"
                    alignItems="center"
                  >
                    <s-text weight="bold">{selectedProducts.length} Product(s) selected</s-text>
                    <s-button type="button" variant="primary" onClick={() => handlePickProducts("include")}>
                      Browse Products
                    </s-button>
                  </s-stack>
                  {selectedProducts.length > 0 ? (
                    <s-box>
                      {selectedProducts.map((p, idx) => (
                        <div key={p.id}>
                          {idx > 0 && <s-divider />}
                          <s-box padding="small-300">
                            <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                              <s-stack direction="inline" gap="base" alignItems="center">
                                <s-thumbnail src={p.image || undefined} alt={p.title} size="small" />
                                <s-stack gap="extra-tight">
                                  <s-text weight="semibold">{p.title}</s-text>
                                  {p.price && <s-text tone="subdued" size="small">{p.price}</s-text>}
                                </s-stack>
                              </s-stack>
                              <s-button
                                type="button"
                                variant="primary"
                                tone="critical"
                                icon="delete"
                                accessibilityLabel={`Remove ${p.title}`}
                                onClick={() => setSelectedProducts((prev) => prev.filter((x) => x.id !== p.id))}
                              />
                            </s-stack>
                          </s-box>
                        </div>
                      ))}
                    </s-box>
                  ) : (
                    <s-paragraph tone="subdued">
                      No products selected yet. Click &quot;Browse Products&quot; to pick items.
                    </s-paragraph>
                  )}
                </s-stack>
              )}

              {applyTo === "COLLECTIONS" && (
                <s-stack gap="base">
                  <s-stack
                    background="subdued"
                    padding="small"
                    borderRadius="base"
                    direction="inline"
                    justifyContent="space-between"
                    alignItems="center"
                  >
                    <s-text weight="bold">{selectedCollections.length} Collection(s) selected</s-text>
                    <s-button type="button" variant="primary" onClick={handlePickCollections}>
                      Browse Collections
                    </s-button>
                  </s-stack>
                  {selectedCollections.length > 0 ? (
                    <s-box>
                      {selectedCollections.map((c, idx) => (
                        <div key={c.id}>
                          {idx > 0 && <s-divider />}
                          <s-box padding="small-300">
                            <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                              <s-stack direction="inline" gap="base" alignItems="center">
                                <s-thumbnail src={c.image || undefined} alt={c.title} size="small" />
                                <s-text weight="semibold">{c.title}</s-text>
                              </s-stack>
                              <s-button
                                type="button"
                                variant="primary"
                                tone="critical"
                                icon="delete"
                                accessibilityLabel={`Remove ${c.title}`}
                                onClick={() => setSelectedCollections((prev) => prev.filter((x) => x.id !== c.id))}
                              />
                            </s-stack>
                          </s-box>
                        </div>
                      ))}
                    </s-box>
                  ) : (
                    <s-paragraph tone="subdued">
                      No collections selected yet. Click &quot;Browse Collections&quot; to pick collections.
                    </s-paragraph>
                  )}
                </s-stack>
              )}

              <s-stack gap="base">
                <s-stack
                  background="subdued"
                  padding="small"
                  borderRadius="base"
                  direction="inline"
                  justifyContent="space-between"
                  alignItems="center"
                >
                  <s-text weight="bold">{excludedProducts.length} Excluded product(s)</s-text>
                  <s-button type="button" variant="secondary" onClick={() => handlePickProducts("exclude")}>
                    Select Exclusions
                  </s-button>
                </s-stack>
                {excludedProducts.length > 0 && (
                  <s-box>
                    {excludedProducts.map((p, idx) => (
                      <div key={p.id}>
                        {idx > 0 && <s-divider />}
                        <s-box padding="small-300">
                          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                            <s-stack direction="inline" gap="base" alignItems="center">
                              <s-thumbnail src={p.image || undefined} alt={p.title} size="small" />
                              <s-stack gap="extra-tight">
                                <s-text weight="semibold">{p.title}</s-text>
                                {p.price && <s-text tone="subdued" size="small">{p.price}</s-text>}
                              </s-stack>
                            </s-stack>
                            <s-button
                              type="button"
                              variant="primary"
                              tone="critical"
                              icon="delete"
                              accessibilityLabel={`Remove ${p.title}`}
                              onClick={() => setExcludedProducts((prev) => prev.filter((x) => x.id !== p.id))}
                            />
                          </s-stack>
                        </s-box>
                      </div>
                    ))}
                  </s-box>
                )}
              </s-stack>
            </s-stack>
          </s-section>

          <s-section heading="Announcement bar">
            <s-stack gap="base">
              <s-checkbox
                label="Show storefront announcement bar for this sale"
                checked={showAnnouncementBar}
                onChange={(e) => setShowAnnouncementBar(e.target.checked)}
              />
              {showAnnouncementBar && (
                <>
                  <s-text-field
                    label="Announcement Text"
                    value={announcementText}
                    onInput={(e) => setAnnouncementText(e.target.value)}
                  />
                  <s-select
                    label="Display on pages"
                    value={announcementPages}
                    onChange={(e) => setAnnouncementPages(e.target.value)}
                  >
                    <s-option value="ALL">All Storefront Pages</s-option>
                    <s-option value="TARGET">Only Matching Product / Collection Pages</s-option>
                  </s-select>
                </>
              )}
            </s-stack>
          </s-section>

          <s-section heading="Active dates">
            <s-stack gap="base">
              {shopTimezone && (
                <s-paragraph tone="subdued">
                  Times are based on your store timezone ({shopTimezone}).
                </s-paragraph>
              )}
              <s-grid gridTemplateColumns="repeat(2, 1fr)" gap="base">
                <s-grid-item gridColumn="span 1">
                  <s-date-field
                    label="Start date"
                    value={startsAtDate || ""}
                    onChange={(e) => setStartsAtDate(e.target.value)}
                  ></s-date-field>
                </s-grid-item>
                <s-grid-item gridColumn="span 1">
                  <s-select
                    label={`Start time (${timezoneAbbr})`}
                    value={startsAtTime}
                    onChange={(e) => setStartsAtTime(e.target.value)}
                  >
                    {timeOptions.map((opt) => (
                      <s-option key={opt.value} value={opt.value}>{opt.label}</s-option>
                    ))}
                  </s-select>
                </s-grid-item>
                <s-grid-item gridColumn="span 2">
                  <s-checkbox
                    label="Set end date"
                    checked={hasEndDate}
                    onChange={(e) => {
                      const checked = e.currentTarget.checked;
                      setHasEndDate(checked);
                      if (!checked) {
                        setEndsAtDate("");
                        setEndsAtTime("23:59:59");
                      }
                    }}
                  />
                </s-grid-item>
                {hasEndDate && (
                  <>
                    <s-grid-item gridColumn="span 1">
                      <s-date-field
                        label="End date"
                        value={endsAtDate || ""}
                        allow={`${startsAtDate}--`}
                        onChange={(e) => setEndsAtDate(e.target.value)}
                      ></s-date-field>
                    </s-grid-item>
                    <s-grid-item gridColumn="span 1">
                      <s-select
                        label={`End time (${timezoneAbbr})`}
                        value={endsAtTime}
                        onChange={(e) => setEndsAtTime(e.target.value)}
                      >
                        {timeOptions.map((opt) => (
                          <s-option key={opt.value} value={opt.value}>{opt.label}</s-option>
                        ))}
                      </s-select>
                    </s-grid-item>
                  </>
                )}
              </s-grid>
            </s-stack>
          </s-section>

          <s-section heading="Status">
            <s-select label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <s-option value="ACTIVE">Active</s-option>
              <s-option value="DEACTIVATED">Draft / Deactivated</s-option>
            </s-select>
          </s-section>
        </s-stack>
      </form>

      <s-section slot="aside" heading="Summary">
        <s-stack gap="base">
          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
            <s-text weight="bold">{title.trim() || "Untitled Offer"}</s-text>
            <s-badge tone={status === "ACTIVE" ? "success" : "subdued"}>{status}</s-badge>
          </s-stack>
          <s-divider />
          <s-stack gap="tight">
            <s-text weight="bold">Type and method</s-text>
            <s-text tone="subdued">• Product / Flash Sale Discount</s-text>
            <s-text tone="subdued">• Automatic discount</s-text>
          </s-stack>
          <s-stack gap="tight">
            <s-text weight="bold">Discount details</s-text>
            <s-text tone="subdued">• {discountLabel}</s-text>
            {hasMaxCap && maxCap && (
              <s-text tone="subdued">• Max Cap: {shopCurrency} {maxCap}</s-text>
            )}
            <s-text tone="subdued">
              • Applies to:{" "}
              {applyTo === "ALL"
                ? "Entire Store"
                : applyTo === "COLLECTIONS"
                  ? `${selectedCollections.length} Collection(s)`
                  : `${selectedProducts.length} Product(s)`}
            </s-text>
          </s-stack>
          <s-stack gap="tight">
            <s-text weight="bold">Active dates</s-text>
            <s-text tone="subdued">
              • Starts {startsAtDate} at {formatTime12h(startsAtTime)} ({timezoneAbbr})
            </s-text>
            {hasEndDate && (
              <s-text tone="subdued">
                • Ends {endsAtDate} at {formatTime12h(endsAtTime)} ({timezoneAbbr})
              </s-text>
            )}
          </s-stack>
        </s-stack>
      </s-section>
    </s-page>
  );
}
