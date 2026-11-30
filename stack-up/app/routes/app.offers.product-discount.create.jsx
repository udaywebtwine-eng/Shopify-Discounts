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
  getShopTodayDate,
  getShopCurrentTime,
  formatTime12h,
  getTimezoneAbbr,
  generateTimeOptions,
  dateToShopISO,
  computeOfferStatus,
  setShopTimezoneCache,
} from "../utils/timezone";
import { ensureMasterDiscounts } from "../utils/masterDiscount.server";
import { syncAllActiveProductDiscountOffersToShopMetafield } from "../utils/productDiscountMetafields.server";
import {
  getActiveProductDiscountConflicts,
  checkProductDiscountConflicts,
} from "../utils/productConflicts.server";
import { getProductDiscountConflictBanner } from "../utils/productDiscountConstants";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const cleanShop = shop.replace(".myshopify.com", "");

  let masterStatus = null;
  try {
    masterStatus = await ensureMasterDiscounts(admin);
  } catch (err) {
    console.warn("[ProductDiscountCreate:Loader] Could not verify master discounts:", err);
  }

  const shopTimezone = await getShopTimezone(admin, shop);
  if (shop && shopTimezone) {
    setShopTimezoneCache(shop, shopTimezone);
  }
  const timezoneAbbr = getTimezoneAbbr(shopTimezone);
  const currentTime = getShopCurrentTime(shopTimezone);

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
    console.warn("[ProductDiscountCreate:Loader] Failed to fetch currency:", err);
  }

  const count = await prisma.offer.count({
    where: {
      type: "PRODUCT_DISCOUNT",
      OR: [{ shop }, { shop: cleanShop }, { shop: `${cleanShop}.myshopify.com` }],
    },
  });

  const conflictData = await getActiveProductDiscountConflicts({ shop });

  return {
    shopTimezone,
    timezoneAbbr,
    currentTime,
    shopCurrency,
    nextOfferNumber: count + 1,
    isFunctionDeployed: Boolean(masterStatus?.productDiscountMaster),
    conflictData,
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const formData = await request.formData();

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

  const combinesWithOrder = true;
  const combinesWithProduct = false;
  const combinesWithShipping = true;

  if (!title) return { error: "Please enter an offer title." };
  if (discountValue <= 0) {
    return {
      error:
        discountType === "PERCENTAGE"
          ? "Percentage must be between 1 and 100."
          : "Fixed discount amount must be greater than 0.",
    };
  }
  if (applyTo === "PRODUCTS" && (!Array.isArray(products) || products.length === 0)) {
    return { error: "Please select at least 1 product." };
  }
  if (applyTo === "COLLECTIONS" && (!Array.isArray(collections) || collections.length === 0)) {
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
      });
      if (conflictCheck.hasConflict) {
        return { error: conflictCheck.error };
      }
    }

    const numericId = String(Date.now());
    const discountId = `stackup://product-discount/${numericId}`;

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

    await prisma.offer.create({
      data: {
        shop,
        discountId,
        numericId,
        title,
        type: "PRODUCT_DISCOUNT",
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

    return redirect("/app/offers");
  } catch (err) {
    console.error("[ProductDiscountCreate:Action] Error:", err);
    return { error: `Failed to create Product Discount offer: ${err.message}` };
  }
};

export default function ProductDiscountCreate() {
  const {
    shopTimezone,
    timezoneAbbr,
    shopCurrency,
    nextOfferNumber,
    isFunctionDeployed,
    conflictData,
  } = useLoaderData();
  const actionData = useActionData();
  const navigation = useNavigation();
  const submit = useSubmit();
  const shopify = useAppBridge();

  const [isSaving, setIsSaving] = useState(false);
  const isRedirecting =
    navigation.state === "loading" &&
    navigation.location?.pathname !== "/app/offers/product-discount/create";
  const isSubmitting =
    (isSaving ||
      navigation.state === "submitting" ||
      (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post")) &&
    !isRedirecting;

  const todayStr = getShopTodayDate(shopTimezone);
  const timeOptions = useMemo(() => generateTimeOptions(), []);
  const defaultTitle = `Flash Sale #${nextOfferNumber}`;
  const defaultAnnouncementText = "🔥 Flash Sale: Save {discount} today!";
  const defaultApplyTo = conflictData?.anyProductDiscountOffer ? "PRODUCTS" : "ALL";

  const [title, setTitle] = useState(defaultTitle);
  const [discountType, setDiscountType] = useState("PERCENTAGE");
  const [discountValue, setDiscountValue] = useState("20");
  const [hasMaxCap, setHasMaxCap] = useState(false);
  const [maxCap, setMaxCap] = useState("");
  const [applyTo, setApplyTo] = useState(defaultApplyTo);
  const [selectedProducts, setSelectedProducts] = useState([]);
  const [selectedCollections, setSelectedCollections] = useState([]);
  const [excludedProducts, setExcludedProducts] = useState([]);

  const [startsAtDate, setStartsAtDate] = useState(todayStr);
  const [startsAtTime, setStartsAtTime] = useState("00:00:00");
  const [hasEndDate, setHasEndDate] = useState(false);
  const [endsAtDate, setEndsAtDate] = useState(todayStr);
  const [endsAtTime, setEndsAtTime] = useState("23:59:59");

  const [showAnnouncementBar, setShowAnnouncementBar] = useState(true);
  const [announcementText, setAnnouncementText] = useState(defaultAnnouncementText);
  const [announcementPages, setAnnouncementPages] = useState("ALL");

  const [status, setStatus] = useState("ACTIVE");
  const [clientError, setClientError] = useState("");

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

  const isDirty = Boolean(
    title.trim() !== defaultTitle ||
      discountType !== "PERCENTAGE" ||
      String(discountValue) !== "20" ||
      hasMaxCap ||
      maxCap !== "" ||
      applyTo !== defaultApplyTo ||
      selectedProducts.length > 0 ||
      selectedCollections.length > 0 ||
      excludedProducts.length > 0 ||
      startsAtDate !== todayStr ||
      startsAtTime !== "00:00:00" ||
      hasEndDate ||
      !showAnnouncementBar ||
      announcementText !== defaultAnnouncementText ||
      announcementPages !== "ALL" ||
      status !== "ACTIVE"
  );

  const showSaveBar = (isDirty || isSubmitting) && !isRedirecting;

  useEffect(() => {
    if (isRedirecting) {
      setIsSaving(false);
      shopify.saveBar?.hide("create-product-discount-save-bar");
    }
  }, [isRedirecting, shopify]);

  useEffect(() => {
    if (actionData?.error) {
      setIsSaving(false);
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  const handleDiscard = () => {
    setTitle(defaultTitle);
    setDiscountType("PERCENTAGE");
    setDiscountValue("20");
    setHasMaxCap(false);
    setMaxCap("");
    setApplyTo(defaultApplyTo);
    setSelectedProducts([]);
    setSelectedCollections([]);
    setExcludedProducts([]);
    setStartsAtDate(todayStr);
    setStartsAtTime("00:00:00");
    setHasEndDate(false);
    setEndsAtDate(todayStr);
    setEndsAtTime("23:59:59");
    setShowAnnouncementBar(true);
    setAnnouncementText(defaultAnnouncementText);
    setAnnouncementPages("ALL");
    setStatus("ACTIVE");
    setClientError("");
    shopify.saveBar?.hide("create-product-discount-save-bar");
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

  const handleSubmit = () => {
    setClientError("");
    if (conflictBanner) {
      setClientError(conflictBanner.message);
      shopify.toast?.show(conflictBanner.message, { isError: true });
      return;
    }
    if (!title.trim()) {
      setClientError("Please enter an offer title.");
      return;
    }
    const val = parseFloat(discountValue);
    if (!Number.isFinite(val) || val <= 0 || (discountType === "PERCENTAGE" && val > 100)) {
      setClientError(
        discountType === "PERCENTAGE"
          ? "Percentage must be between 1 and 100."
          : "Fixed discount must be greater than 0."
      );
      return;
    }
    if (applyTo === "PRODUCTS" && selectedProducts.length === 0) {
      setClientError("Please select at least 1 product.");
      return;
    }
    if (applyTo === "COLLECTIONS" && selectedCollections.length === 0) {
      setClientError("Please select at least 1 collection.");
      return;
    }

    setIsSaving(true);
    const fd = new FormData();
    fd.append("title", title.trim());
    fd.append("discountType", discountType);
    fd.append("discountValue", String(val));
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

  const discountLabel =
    discountType === "PERCENTAGE"
      ? `${discountValue || 0}% OFF`
      : `${shopCurrency} ${discountValue || 0} OFF each`;

  return (
    <s-page heading="Create Product / Flash Sale Discount">
      <s-link slot="breadcrumb-actions" href="/app/offers">
        All Discounts
      </s-link>

      <SaveBar id="create-product-discount-save-bar" open={showSaveBar}>
        <button
          type="button"
          variant="primary"
          onClick={handleSubmit}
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
          handleSubmit();
        }}
      >
        <s-stack gap="base">
          {!isFunctionDeployed && (
            <s-banner tone="warning" heading="Master Discount pending">
              <s-paragraph>
                Run <code>shopify app deploy</code> or reload the app so the{" "}
                <strong>product-discount</strong> function is registered in Shopify.
              </s-paragraph>
            </s-banner>
          )}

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

          {(clientError || actionData?.error) && (
            <s-banner tone="critical" heading="Validation Error">
              <s-paragraph>{clientError || actionData?.error}</s-paragraph>
            </s-banner>
          )}

          {/* 1. Offer Title & Discount Value */}
          <s-section heading="Offer details">
            <s-grid gridTemplateColumns="repeat(10, 1fr)" gap="small">
              <s-grid-item gridColumn="span 10">
                <s-text-field
                  label="Discount title (Internal & Checkout)"
                  value={title}
                  onInput={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Weekend Flash Sale 25% OFF"
                  details="Shown at checkout and in Shopify Admin when this discount applies."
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
                    details="Caps the total discount amount per order across qualifying items."
                  />
                </s-grid-item>
              )}
            </s-grid>
          </s-section>

          {/* 2. Product / Collection Targeting */}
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

          {/* 3. Announcement Bar */}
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
                    details="Use {discount} to auto-insert the discount value."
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

          {/* 4. Schedule */}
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
                    allow={`${todayStr}--`}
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
                      <s-option key={opt.value} value={opt.value}>
                        {opt.label}
                      </s-option>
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
                        allow={`${startsAtDate || todayStr}--`}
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
                          <s-option key={opt.value} value={opt.value}>
                            {opt.label}
                          </s-option>
                        ))}
                      </s-select>
                    </s-grid-item>
                  </>
                )}
              </s-grid>
            </s-stack>
          </s-section>

          {/* 5. Status */}
          <s-section heading="Status">
            <s-select label="Offer Status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <s-option value="ACTIVE">Active</s-option>
              <s-option value="DEACTIVATED">Draft / Deactivated</s-option>
            </s-select>
          </s-section>
        </s-stack>
      </form>

      {/* Right Sidebar: Summary in slot="aside" matching Volume/CartGoal */}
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
            {excludedProducts.length > 0 && (
              <s-text tone="subdued">• Excluded: {excludedProducts.length} Product(s)</s-text>
            )}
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
