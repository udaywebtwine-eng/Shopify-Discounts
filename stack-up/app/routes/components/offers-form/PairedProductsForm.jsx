/* eslint-disable react/prop-types */
import { useState, useEffect, useMemo, useRef } from "react";
import { useActionData, useNavigation, useSubmit, useSearchParams } from "react-router";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import {
  getShopTodayDate,
  formatTime12h,
  getTimezoneAbbr,
  generateTimeOptions,
  dateToShopISO,
  computeOfferStatus,
} from "../../../utils/timezone";
import WidgetPreview from "../Preview/WidgetPreview";
import ThemeBlockStatusBanner from "../ThemeBlockStatusBanner";
import OfferScheduleSection from "../time-schedule/OfferScheduleSection";

function formatCurrency(amount, shopCurrency) {
  const value = Number(amount) || 0;
  if (!shopCurrency) return value.toFixed(2);
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: shopCurrency,
    }).format(value);
  } catch {
    return value.toFixed(2);
  }
}

function CreatePairedProductsOffer(props) {
  const { functionId, shopTimezone, timezoneAbbr, currentTime, shop, shopCurrency, widgetSettings, usedMainProducts = [] } = props;
  const actionData = useActionData();
  const navigation = useNavigation();
  const submit = useSubmit();
  const shopify = useAppBridge();

  const DEFAULT_PERCENTAGE = "10";

  const [title, setTitle] = useState("");
  const [widgetTitle, setWidgetTitle] = useState("");
  const [percentage, setPercentage] = useState(DEFAULT_PERCENTAGE);

  // Main Products list
  const [mainProducts, setMainProducts] = useState([]);

  // Sub Products list
  const [subProducts, setSubProducts] = useState([]);

  // Combinations
  const [combinesWithOrder, setCombinesWithOrder] = useState(false);
  const [combinesWithProduct, setCombinesWithProduct] = useState(false);
  const [combinesWithShipping, setCombinesWithShipping] = useState(false);

  // Dates in shop's timezone
  const todayStr = getShopTodayDate(shopTimezone);
  const defaultStartTime = currentTime || "00:00:00";
  const [startsAtDate, setStartsAtDate] = useState(todayStr);
  const [startsAtTime, setStartsAtTime] = useState(defaultStartTime);
  const [hasEndDate, setHasEndDate] = useState(false);
  const [endsAtDate, setEndsAtDate] = useState("");
  const [endsAtTime, setEndsAtTime] = useState("23:59:59");
  const tzAbbr = timezoneAbbr || getTimezoneAbbr(shopTimezone);

  const startTimeOptions = useMemo(() => generateTimeOptions(false, defaultStartTime), [defaultStartTime]);
  const endTimeOptions = useMemo(() => generateTimeOptions(true), []);

  // Conflict banner state
  const [conflictBanner, setConflictBanner] = useState(null);

  // Helper to format selection IDs and variants for Shopify App Bridge ResourcePicker
  const buildResourceSelection = (products) =>
    products.map((p) => {
      const item = { id: p.id };
      if (Array.isArray(p.variants) && p.variants.length > 0) {
        item.variants = p.variants.map((v) => ({ id: typeof v === "string" ? v : v.id }));
      }
      return item;
    });

  // Resource Picker for Main Products
  const handleOpenMainProductPicker = async () => {
    try {
      const selection = buildResourceSelection(mainProducts);
      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        action: "select",
        filter: {
          archived: false,
          draft: false,
          query: "status:active",
        },
        selectionIds: selection,
        initialSelectionIds: selection,
      });

      if (selected && Array.isArray(selected)) {
        // Filter out any products already used in active offers
        const usedIdMap = new Map((usedMainProducts || []).map((u) => [u.numericId, u]));
        const conflictingItems = [];
        const validSelected = [];
        let firstConflictLink = null;

        selected.forEach((p) => {
          const numId = String(p.id).split("/").pop();
          if (usedIdMap.has(numId)) {
            const conflict = usedIdMap.get(numId);
            conflictingItems.push(`"${p.title}" (in offer: "${conflict.offerTitle}")`);
            if (!firstConflictLink && conflict.editUrl) {
              firstConflictLink = conflict.editUrl;
            }
          } else {
            validSelected.push(p);
          }
        });

        if (conflictingItems.length > 0) {
          setConflictBanner({
            message: `${conflictingItems.join(", ")} already has an active bundle offer. A product can only have one active bundle at a time. To use it here, please remove or deactivate it from the other offer first.`,
            url: firstConflictLink,
          });
        } else {
          setConflictBanner(null);
        }

        setMainProducts(
          validSelected.map((p) => {
            const image =
              p.images?.[0]?.originalSrc ||
              p.images?.[0]?.src ||
              p.featuredImage?.url ||
              p.image?.src ||
              "";
            const rawPrice = p.variants?.[0]?.price ?? p.price ?? "";
            const price = rawPrice ? String(rawPrice) : "";
            const existing = mainProducts.find((item) => item.id === p.id);
            return {
              id: p.id,
              title: p.title,
              handle: p.handle || existing?.handle || "",
              image,
              price,
              quantity: existing?.quantity || 1,
              variants: p.variants
                ? p.variants.map((v) => ({ id: v.id }))
                : existing?.variants || [],
            };
          })
        );
      }
    } catch (e) {
      console.warn("Main product picker dismissed:", e);
    }
  };

  // Resource Picker for Sub Products
  const handleOpenSubProductPicker = async () => {
    try {
      const selection = buildResourceSelection(subProducts);
      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        action: "select",
        filter: {
          archived: false,
          draft: false,
          query: "status:active",
        },
        selectionIds: selection,
        initialSelectionIds: selection,
      });

      if (selected && Array.isArray(selected)) {
        setSubProducts(
          selected.map((p) => {
            const image =
              p.images?.[0]?.originalSrc ||
              p.images?.[0]?.src ||
              p.featuredImage?.url ||
              p.image?.src ||
              "";
            const rawPrice = p.variants?.[0]?.price ?? p.price ?? "";
            const price = rawPrice ? String(rawPrice) : "";
            const existing = subProducts.find((item) => item.id === p.id);
            return {
              id: p.id,
              title: p.title,
              handle: p.handle || existing?.handle || "",
              image,
              price,
              quantity: existing?.quantity || 1,
              variants: p.variants
                ? p.variants.map((v) => ({ id: v.id }))
                : existing?.variants || [],
            };
          })
        );
      }
    } catch (e) {
      console.warn("Sub product picker dismissed:", e);
    }
  };

  const removeMainProduct = (productId) => {
    setMainProducts((prev) => prev.filter((p) => p.id !== productId));
  };

  const removeSubProduct = (productId) => {
    setSubProducts((prev) => prev.filter((p) => p.id !== productId));
  };

  const updateMainProductQuantity = (productId, newQty) => {
    setMainProducts((prev) =>
      prev.map((p) =>
        p.id === productId
          ? { ...p, quantity: newQty === "" ? "" : Math.max(1, parseInt(newQty, 10) || 1) }
          : p
      )
    );
  };

  const handleBlurMainProductQuantity = (productId) => {
    setMainProducts((prev) =>
      prev.map((p) =>
        p.id === productId && (!p.quantity || p.quantity < 1)
          ? { ...p, quantity: 1 }
          : p
      )
    );
  };

  const updateSubProductQuantity = (productId, newQty) => {
    setSubProducts((prev) =>
      prev.map((p) =>
        p.id === productId
          ? { ...p, quantity: newQty === "" ? "" : Math.max(1, parseInt(newQty, 10) || 1) }
          : p
      )
    );
  };

  const handleBlurSubProductQuantity = (productId) => {
    setSubProducts((prev) =>
      prev.map((p) =>
        p.id === productId && (!p.quantity || p.quantity < 1)
          ? { ...p, quantity: 1 }
          : p
      )
    );
  };

  const [isSaving, setIsSaving] = useState(false);
  const isRedirecting = navigation.state === "loading" && navigation.location?.pathname !== "/app/offers/paired/create";
  const isSubmitting = (isSaving || navigation.state === "submitting" || (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post")) && !isRedirecting;

  const isDirty = Boolean(
    title.trim() !== "" ||
    widgetTitle.trim() !== "" ||
    percentage !== DEFAULT_PERCENTAGE ||
    mainProducts.length > 0 ||
    subProducts.length > 0 ||
    combinesWithOrder ||
    combinesWithProduct ||
    combinesWithShipping ||
    startsAtDate !== todayStr ||
    startsAtTime !== defaultStartTime ||
    hasEndDate ||
    endsAtDate !== "" ||
    endsAtTime !== "23:59:59"
  );

  const showSaveBar = (isDirty || isSubmitting) && !isRedirecting;

  useEffect(() => {
    if (isRedirecting) {
      setIsSaving(false);
      shopify.saveBar?.hide("create-paired-offer-save-bar");
    }
  }, [isRedirecting, shopify]);

  useEffect(() => {
    if (navigation.state === "idle") {
      setIsSaving(false);
    }
  }, [navigation.state]);

  useEffect(() => {
    return () => {
      shopify.saveBar?.hide("create-paired-offer-save-bar");
    };
  }, [shopify]);

  const handleDiscard = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    setTitle("");
    setWidgetTitle("");
    setPercentage(DEFAULT_PERCENTAGE);
    setMainProducts([]);
    setSubProducts([]);
    setCombinesWithOrder(false);
    setCombinesWithProduct(false);
    setCombinesWithShipping(false);
    setStartsAtDate(todayStr);
    setStartsAtTime(defaultStartTime);
    setHasEndDate(false);
    setEndsAtDate("");
    setEndsAtTime("23:59:59");
    setIsSaving(false);
    shopify.saveBar?.hide("create-paired-offer-save-bar");
  };

  useEffect(() => {
    if (actionData?.error) {
      setIsSaving(false);
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  const handleSubmit = () => {
    if (!title.trim()) {
      shopify.toast.show("Please enter an offer title", { isError: true });
      return;
    }
    const pct = parseFloat(percentage);
    if (isNaN(pct) || pct <= 0 || pct > 100) {
      shopify.toast.show("Enter a discount between 1% and 100%", { isError: true });
      return;
    }
    if (mainProducts.length === 0) {
      shopify.toast.show("Select at least one main product", { isError: true });
      return;
    }
    if (subProducts.length === 0) {
      shopify.toast.show("Select at least one add-on product", { isError: true });
      return;
    }
    if (!startsAtDate || !startsAtDate.trim()) {
      shopify.toast.show("Please enter a start date", { isError: true });
      return;
    }
    if (hasEndDate && (!endsAtDate || !endsAtDate.trim())) {
      shopify.toast.show("Please enter an end date", { isError: true });
      return;
    }
    if (hasEndDate && endsAtDate && startsAtDate) {
      if (endsAtDate < startsAtDate) {
        shopify.toast.show("End date must be on or after start date", { isError: true });
        return;
      }
      if (endsAtDate === startsAtDate && endsAtTime <= startsAtTime) {
        shopify.toast.show("End time must be after start time on the same day", { isError: true });
        return;
      }
    }

    setIsSaving(true);

    const formData = new FormData();
    formData.append("title", title);
    formData.append("widgetTitle", widgetTitle);
    formData.append("percentage", percentage);
    formData.append(
      "mainProductIds",
      JSON.stringify(mainProducts.map((p) => p.id))
    );
    formData.append(
      "subProductIds",
      JSON.stringify(subProducts.map((p) => p.id))
    );
    formData.append(
      "mainProducts",
      JSON.stringify(
        mainProducts.map((p) => ({
          id: p.id,
          quantity: Math.max(1, parseInt(p.quantity, 10) || 1),
          variants: (p.variants || []).map((v) => ({ id: typeof v === "object" ? v.id : v })),
        }))
      )
    );
    formData.append(
      "subProducts",
      JSON.stringify(
        subProducts.map((p) => ({
          id: p.id,
          quantity: Math.max(1, parseInt(p.quantity, 10) || 1),
          variants: (p.variants || []).map((v) => ({ id: typeof v === "object" ? v.id : v })),
        }))
      )
    );
    formData.append("combinesWithOrder", String(combinesWithOrder));
    formData.append("combinesWithProduct", String(combinesWithProduct));
    formData.append("combinesWithShipping", String(combinesWithShipping));
    formData.append("startsAtDate", startsAtDate);
    formData.append("startsAtTime", startsAtTime);
    formData.append("startsAt", startsAtDate);
    formData.append("hasEndDate", String(hasEndDate));
    if (hasEndDate && endsAtDate) {
      formData.append("endsAtDate", endsAtDate);
      formData.append("endsAtTime", endsAtTime);
      formData.append("endsAt", endsAtDate);
    }
    if (functionId) {
      formData.append("functionId", functionId);
    }

    submit(formData, { method: "post" });
  };

  return (
    <s-page heading="Create Frequently Bought Offer">
      <s-link slot="breadcrumb-actions" href="/app/offers">
        All Discounts
      </s-link>

      <SaveBar id="create-paired-offer-save-bar" open={showSaveBar}>
        <button
          type="button"
          variant="primary"
          onClick={handleSubmit}
          loading={isSubmitting ? "true" : undefined}
          disabled={isSubmitting ? "true" : undefined}
        >
          Save
        </button>
        <button
          type="button"
          onClick={handleDiscard}
          disabled={isSubmitting ? "true" : undefined}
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
          {conflictBanner && (
            <s-banner
              tone="critical"
              heading="Product already has an active offer"
              dismissible
              onDismiss={() => setConflictBanner(null)}
            >
              <s-paragraph>
                {typeof conflictBanner === "object" ? conflictBanner.message : conflictBanner}
              </s-paragraph>
              {typeof conflictBanner === "object" && conflictBanner.url && (
                <s-button slot="secondary-actions" href={conflictBanner.url}>
                  View conflicting offer
                </s-button>
              )}
            </s-banner>
          )}

          {/* Offer Details */}
          <s-section heading="Offer details">
            <s-grid
              gridTemplateColumns="repeat(10, 1fr)"
              gap="small"
              justifyContent="center"
            >
              <s-grid-item gridColumn="span 7">
                <s-text-field
                  label="Offer name (shown at checkout)"
                  name="title"
                  placeholder="e.g. Phone + Charger Bundle 20% OFF"
                  value={title}
                  maxLength={60}
                  onInput={(e) => setTitle(e.target.value.toUpperCase().slice(0, 60))}
                  details={`Shown in UPPERCASE at checkout (${title.length}/60).`}
                  required
                ></s-text-field>
              </s-grid-item>
              <s-grid-item gridColumn="span 3">
                <s-number-field
                  label="Discount percentage"
                  name="percentage"
                  min="1"
                  max="100"
                  step="1"
                  suffix="%"
                  placeholder="10"
                  value={percentage}
                  onInput={(e) => setPercentage(e.target.value)}
                ></s-number-field>
              </s-grid-item>

              <s-grid-item gridColumn="span 10">
                <s-text-field
                  label="Storefront heading"
                  name="widgetTitle"
                  placeholder="e.g. Frequently Bought Together (leave blank for default)"
                  value={widgetTitle}
                  maxLength={80}
                  onInput={(e) => setWidgetTitle(e.target.value.slice(0, 80))}
                  details="Custom heading shown above the bundle widget on the storefront for this offer."
                ></s-text-field>
              </s-grid-item>
            </s-grid>
          </s-section>

          {/* 1. Main Products */}
          <s-section heading="1. Choose main products">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Choose the primary product page(s) where this bundle will be displayed. When a customer views any of these product pages, the bundle widget will appear.
              </s-paragraph>

              <s-stack gap="base">
                <s-stack background="subdued" padding="small" borderRadius="base" direction="inline" justifyContent="space-between" alignItems="center">
                  <s-text weight="bold">
                    {mainProducts.length} Main Product(s) selected
                  </s-text>
                  <s-button type="button" variant="primary" onClick={handleOpenMainProductPicker}>
                    Browse Main Products
                  </s-button>
                </s-stack>

                {mainProducts.length > 0 ? (
                  <s-box>
                    {mainProducts.map((p, idx) => (
                      <div key={p.id}>
                        {idx > 0 && <s-divider />}
                        <s-box padding="small-300">
                          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                            <s-stack direction="inline" gap="base" alignItems="center">
                              {p.image ? (
                                <s-thumbnail
                                  id={idx}
                                  src={p.image}
                                  alt={p.title}
                                  size="small"
                                />
                              ) : (
                                <s-thumbnail
                                  id={idx}
                                  alt={p.title}
                                  size="small"
                                />
                              )}
                              <s-stack gap="extra-tight">
                                <s-text weight="semibold">{p.title}</s-text>
                                {p.price && (
                                  <s-text tone="subdued" size="small">
                                    {formatCurrency(p.price, shopCurrency)}
                                  </s-text>
                                )}
                              </s-stack>
                            </s-stack>

                            <s-stack direction="inline" gap="small" alignItems="center">
                              <s-text tone="subdued" size="small" weight="medium">
                                Qty:
                              </s-text>
                              <div style={{ width: "80px" }}>
                                <s-number-field
                                  // label="Quantity"
                                  label-hidden
                                  min="1"
                                  step="1"
                                  value={String(p.quantity ?? 1)}
                                  onInput={(e) => updateMainProductQuantity(p.id, e.target.value)}
                                  onBlur={() => handleBlurMainProductQuantity(p.id)}
                                ></s-number-field>
                              </div>
                              <s-button
                                type="button"
                                variant="primary" tone="critical"
                                icon="delete"
                                accessibilityLabel={`Remove ${p.title}`}
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  removeMainProduct(p.id);
                                }}
                              />
                            </s-stack>
                          </s-stack>
                        </s-box>
                      </div>
                    ))}
                  </s-box>
                ) : (
                  <s-paragraph tone="subdued">
                    No main products selected yet. Click &quot;Browse Main Products&quot; to pick.
                  </s-paragraph>
                )}
              </s-stack>
            </s-stack>
          </s-section>

          {/* 2. Sub Products */}
          <s-section heading="2. Choose add-on products">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Choose the companion/accessory product(s) bundled with the main product. All selected companion products will be displayed together in the storefront bundle widget.
              </s-paragraph>

              <s-stack gap="base">
                <s-stack background="subdued" padding="small" borderRadius="base" direction="inline" justifyContent="space-between" alignItems="center">
                  <s-text weight="bold">
                    {subProducts.length} Sub Product(s) selected
                  </s-text>
                  <s-button type="button" variant="primary" onClick={handleOpenSubProductPicker}>
                    Browse Sub Products
                  </s-button>
                </s-stack>

                {subProducts.length > 0 ? (
                  <s-box>
                    {subProducts.map((p, idx) => (
                      <div key={p.id}>
                        {idx > 0 && <s-divider />}
                        <s-box padding="small-300">
                          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                            <s-stack direction="inline" gap="base" alignItems="center">
                              {p.image ? (
                                <s-thumbnail
                                  id={idx}
                                  src={p.image}
                                  alt={p.title}
                                  size="small"
                                />
                              ) : (
                                <s-thumbnail
                                  id={idx}
                                  alt={p.title}
                                  size="small"
                                />
                              )}
                              <s-stack gap="extra-tight">
                                <s-text weight="semibold">{p.title}</s-text>
                                {p.price && (
                                  <s-text tone="subdued" size="small">
                                    {formatCurrency(p.price, shopCurrency)}
                                  </s-text>
                                )}
                              </s-stack>
                            </s-stack>

                            <s-stack direction="inline" gap="small" alignItems="center">
                              <s-text tone="subdued" size="small" weight="medium">
                                Qty:
                              </s-text>
                              <div style={{ width: "80px" }}>
                                <s-number-field
                                  // label="Quantity"
                                  label-hidden
                                  min="1"
                                  step="1"
                                  value={String(p.quantity ?? 1)}
                                  onInput={(e) => updateSubProductQuantity(p.id, e.target.value)}
                                  onBlur={() => handleBlurSubProductQuantity(p.id)}
                                ></s-number-field>
                              </div>
                              <s-button
                                type="button"
                                variant="primary" tone="critical"
                                icon="delete"
                                accessibilityLabel={`Remove ${p.title}`}
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  removeSubProduct(p.id);
                                }}
                              />
                            </s-stack>
                          </s-stack>
                        </s-box>
                      </div>
                    ))}
                  </s-box>
                ) : (
                  <s-paragraph tone="subdued">
                    No sub products selected yet. Click &quot;Browse Sub Products&quot; to pick.
                  </s-paragraph>
                )}
              </s-stack>
            </s-stack>
          </s-section>


          {/* Active Dates */}
          <OfferScheduleSection
            shopTimezone={shopTimezone}
            timezoneAbbr={tzAbbr}
            todayStr={todayStr}
            minStartDate={todayStr}
            startsAtDate={startsAtDate}
            onStartsAtDateChange={setStartsAtDate}
            startsAtTime={startsAtTime}
            onStartsAtTimeChange={setStartsAtTime}
            hasEndDate={hasEndDate}
            onHasEndDateChange={setHasEndDate}
            endsAtDate={endsAtDate}
            onEndsAtDateChange={setEndsAtDate}
            endsAtTime={endsAtTime}
            onEndsAtTimeChange={setEndsAtTime}
            startTimeOptions={startTimeOptions}
            endTimeOptions={endTimeOptions}
          />

          {/* Combinations */}
          <s-section heading="Combinations">
            <s-grid
              gridTemplateColumns="auto minmax(0, 1fr)"
              gap="base"
              alignItems="start"
            >
              <s-box
                padding="small"
                background="subdued"
                borderRadius="base"
              >
                <s-icon type="settings" />
              </s-box>

              <s-stack gap="small-100">
                <s-heading type="strong">
                  Managed store-wide in App Settings
                </s-heading>

                <s-paragraph color="subdued">
                  Discount combinations (Product, Order, and Shipping)
                  apply globally across all offers. You can configure
                  them anytime in{" "}
                  <s-link href="/app/settings">
                    Settings → Combinations
                  </s-link>.
                </s-paragraph>
              </s-stack>
            </s-grid>
          </s-section>
        </s-stack>
      </form>



      {/* Right side Sidebar: Summary in slot="aside" */}
      <s-section slot="aside" heading="Summary">
        <s-stack gap="base">
          <s-stack gap="tight">
            <s-text weight="bold">Offer title</s-text>
            <s-paragraph tone={title.trim() ? "default" : "subdued"}>
              {title.trim() || "No title set"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Discount value</s-text>
            <s-paragraph tone="subdued">
              • {percentage ? `${percentage}% off order subtotal` : "No discount value set"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Target products (Main)</s-text>
            {mainProducts.length > 0 ? (
              mainProducts.map((p) => (
                <s-paragraph key={p.id} tone="subdued">
                  • {p.quantity || 1}x {p.title}
                </s-paragraph>
              ))
            ) : (
              <s-paragraph tone="subdued">• No main products selected</s-paragraph>
            )}
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Offer products (Sub / Add-on)</s-text>
            {subProducts.length > 0 ? (
              subProducts.map((p) => (
                <s-paragraph key={p.id} tone="subdued">
                  • {p.quantity || 1}x {p.title}
                </s-paragraph>
              ))
            ) : (
              <s-paragraph tone="subdued">• No sub products selected</s-paragraph>
            )}
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Combinations</s-text>
            <s-paragraph tone="subdued">
              • Managed store-wide in <s-link href="/app/settings">Settings</s-link>
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Active dates</s-text>
            <s-paragraph tone="subdued">
              • Starts {startsAtDate || todayStr} at {formatTime12h(startsAtTime)} ({tzAbbr})
              {hasEndDate && endsAtDate ? ` • Ends ${endsAtDate} at ${formatTime12h(endsAtTime)} (${tzAbbr})` : ""}
            </s-paragraph>
          </s-stack>

          <s-stack background="subdued" padding="small" borderRadius="base" gap="small">
            <s-text size="small" weight="bold">How it applies:</s-text>
            <s-paragraph size="small" tone="subdued">
              When a customer adds the required quantity of Main and Sub products to cart, {percentage || "0"}% discount will be applied automatically at checkout.
            </s-paragraph>
          </s-stack>
        </s-stack>
      </s-section>

      {/* Right side Sidebar: Live Widget Preview */}
      <WidgetPreview
        title={title}
        widgetTitle={widgetTitle}
        percentage={percentage}
        mainProducts={mainProducts}
        subProducts={subProducts}
        shopDomain={shop}
        shopCurrency={shopCurrency}
        widgetSettings={widgetSettings}
      />
    </s-page>
  );
}
function PairedProductsEdit(data) {
    const actionData = useActionData();
    const navigation = useNavigation();
    const submit = useSubmit();
    const [searchParams, setSearchParams] = useSearchParams();
    const shopify = useAppBridge();
    const lastHandledActionRef = useRef(null);

    // Handle toast notifications & modal hides based on actionData or query params
    useEffect(() => {
        const actionSuccess =
            actionData && lastHandledActionRef.current !== actionData
                ? actionData.success
                : null;
        if (actionData) {
            lastHandledActionRef.current = actionData;
        }
        if (actionSuccess === "deactivated" || searchParams.get("deactivated") === "true") {
            shopify.toast.show("Offer deactivated successfully!");
            shopify.modal.hide("deactivate-offer-modal");
            const modal = document.getElementById("deactivate-offer-modal");
            if (modal?.hideOverlay) {
                modal.hideOverlay();
            }
            if (searchParams.has("deactivated")) {
                setSearchParams((prev) => {
                    const next = new URLSearchParams(prev);
                    next.delete("deactivated");
                    return next;
                }, { replace: true });
            }
        }
        if (actionSuccess === "activated" || searchParams.get("activated") === "true") {
            setHasEndDate(Boolean(data.hasEndDate));
            setEndsAtDate(data.endsAtDate || data.endsAt || "");
            setEndsAtTime(data.endsAtTime || "23:59:59");
            shopify.toast.show("Offer activated successfully!");
            if (searchParams.has("activated")) {
                setSearchParams((prev) => {
                    const next = new URLSearchParams(prev);
                    next.delete("activated");
                    return next;
                }, { replace: true });
            }
        }
        if (actionSuccess === "saved") {
            shopify.saveBar?.hide("edit-paired-offer-save-bar");
            shopify.toast.show("Offer updated successfully!");
        }
    }, [actionData, searchParams, shopify, setSearchParams, data]);

    const [title, setTitle] = useState(data.title);
    const [widgetTitle, setWidgetTitle] = useState(data.widgetTitle || "");
    const [percentage, setPercentage] = useState(data.percentage);

    // Main Products list
    const [mainProducts, setMainProducts] = useState(data.initialMainProducts);

    // Sub Products list
    const [subProducts, setSubProducts] = useState(data.initialSubProducts);

    // Combinations
    const [combinesWithOrder, setCombinesWithOrder] = useState(
        data.combinesWith.orderDiscounts || false
    );
    const [combinesWithProduct, setCombinesWithProduct] = useState(
        data.combinesWith.productDiscounts || false
    );
    const [combinesWithShipping, setCombinesWithShipping] = useState(
        data.combinesWith.shippingDiscounts || false
    );

    // Dates in shop's timezone
    const todayStr = getShopTodayDate(data.shopTimezone);
    const minStartDate = data.startsAtDate && data.startsAtDate < todayStr ? data.startsAtDate : todayStr;
    const [startsAtDate, setStartsAtDate] = useState(data.startsAtDate || data.startsAt || todayStr);
    const [startsAtTime, setStartsAtTime] = useState(data.startsAtTime || "00:00:00");
    const [hasEndDate, setHasEndDate] = useState(data.hasEndDate);
    const [endsAtDate, setEndsAtDate] = useState(data.endsAtDate || data.endsAt || "");
    const [endsAtTime, setEndsAtTime] = useState(data.endsAtTime || "23:59:59");
    const tzAbbr = data.timezoneAbbr || getTimezoneAbbr(data.shopTimezone);

    // Conflict banner state
    const [conflictBanner, setConflictBanner] = useState(null);

    const startTimeOptions = useMemo(() => generateTimeOptions(false, data.startsAtTime), [data.startsAtTime]);
    const endTimeOptions = useMemo(() => generateTimeOptions(true, data.endsAtTime), [data.endsAtTime]);

    const [isSaving, setIsSaving] = useState(false);
    const isRedirecting = navigation.state === "loading" && !navigation.location?.pathname?.includes("/edit/");
    const isSubmitting = (isSaving || navigation.state === "submitting" || (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post")) && !isRedirecting;
    const submittingIntent = navigation.formData?.get("intent");
    const isDeactivating = isSubmitting && submittingIntent === "deactivate";
    const isDeleting = isSubmitting && submittingIntent === "delete";
    const isActivating = isSubmitting && submittingIntent === "activate";

    // Helper to format selection IDs and variants for Shopify App Bridge ResourcePicker
    const buildResourceSelection = (products) =>
        products.map((p) => {
            const item = { id: p.id };
            if (Array.isArray(p.variants) && p.variants.length > 0) {
                item.variants = p.variants.map((v) => ({ id: typeof v === "string" ? v : v.id }));
            }
            return item;
        });

    // Resource Picker for Main Products
    const handleOpenMainProductPicker = async () => {
        try {
            const selection = buildResourceSelection(mainProducts);
            const selected = await shopify.resourcePicker({
                type: "product",
                multiple: true,
                action: "select",
                filter: {
                    archived: false,
                    draft: false,
                    query: "status:active",
                },
                selectionIds: selection,
                initialSelectionIds: selection,
            });

            if (selected && Array.isArray(selected)) {
                // Filter out any products already used in other active offers
                const usedIdMap = new Map((data.usedMainProducts || []).map((u) => [u.numericId, u]));
                const conflictingItems = [];
                const validSelected = [];
                let firstConflictLink = null;

                const isExpiredOffer = data.computedStatus === "EXPIRED" || data.status === "EXPIRED" || data.status === "DEACTIVATED";

                selected.forEach((p) => {
                    const numId = String(p.id).split("/").pop();
                    if (usedIdMap.has(numId)) {
                        const conflict = usedIdMap.get(numId);
                        conflictingItems.push(`"${p.title}" (in offer: "${conflict.offerTitle}")`);
                        if (!firstConflictLink && conflict.editUrl) {
                            firstConflictLink = conflict.editUrl;
                        }
                        if (isExpiredOffer) {
                            validSelected.push(p);
                        }
                    } else {
                        validSelected.push(p);
                    }
                });

                if (conflictingItems.length > 0) {
                    setConflictBanner({
                        message: `${conflictingItems.join(", ")} already has an active bundle offer. A product can only have one active bundle at a time. To use it here, please remove or deactivate it from the other offer first.`,
                        url: firstConflictLink,
                    });
                } else {
                    setConflictBanner(null);
                }

                setMainProducts(
                    validSelected.map((p) => {
                        const image =
                            p.images?.[0]?.originalSrc ||
                            p.images?.[0]?.src ||
                            p.featuredImage?.url ||
                            p.image?.src ||
                            "";
                        const rawPrice = p.variants?.[0]?.price ?? p.price ?? "";
                        const price = rawPrice ? String(rawPrice) : "";
                        const existing = mainProducts.find((item) => item.id === p.id);
                        return {
                            id: p.id,
                            title: p.title,
                            handle: p.handle || existing?.handle || "",
                            image,
                            price,
                            quantity: existing?.quantity || 1,
                            variants: p.variants
                                ? p.variants.map((v) => ({ id: v.id }))
                                : existing?.variants || [],
                        };
                    })
                );
            }
        } catch (e) {
            console.warn("Main product picker dismissed:", e);
        }
    };

    // Resource Picker for Sub Products
    const handleOpenSubProductPicker = async () => {
        try {
            const selection = buildResourceSelection(subProducts);
            const selected = await shopify.resourcePicker({
                type: "product",
                multiple: true,
                action: "select",
                filter: {
                    archived: false,
                    draft: false,
                    query: "status:active",
                },
                selectionIds: selection,
                initialSelectionIds: selection,
            });

            if (selected && Array.isArray(selected)) {
                setSubProducts(
                    selected.map((p) => {
                        const image =
                            p.images?.[0]?.originalSrc ||
                            p.images?.[0]?.src ||
                            p.featuredImage?.url ||
                            p.image?.src ||
                            "";
                        const rawPrice = p.variants?.[0]?.price ?? p.price ?? "";
                        const price = rawPrice ? String(rawPrice) : "";
                        const existing = subProducts.find((item) => item.id === p.id);
                        return {
                            id: p.id,
                            title: p.title,
                            handle: p.handle || existing?.handle || "",
                            image,
                            price,
                            quantity: existing?.quantity || 1,
                            variants: p.variants
                                ? p.variants.map((v) => ({ id: v.id }))
                                : existing?.variants || [],
                        };
                    })
                );
            }
        } catch (e) {
            console.warn("Sub product picker dismissed:", e);
        }
    };

    const removeMainProduct = (productId) => {
        setMainProducts((prev) => prev.filter((p) => p.id !== productId));
    };

    const removeSubProduct = (productId) => {
        setSubProducts((prev) => prev.filter((p) => p.id !== productId));
    };

    const updateMainProductQuantity = (productId, newQty) => {
        setMainProducts((prev) =>
            prev.map((p) =>
                p.id === productId
                    ? { ...p, quantity: newQty === "" ? "" : Math.max(1, parseInt(newQty, 10) || 1) }
                    : p
            )
        );
    };

    const handleBlurMainProductQuantity = (productId) => {
        setMainProducts((prev) =>
            prev.map((p) =>
                p.id === productId && (!p.quantity || p.quantity < 1)
                    ? { ...p, quantity: 1 }
                    : p
            )
        );
    };

    const updateSubProductQuantity = (productId, newQty) => {
        setSubProducts((prev) =>
            prev.map((p) =>
                p.id === productId
                    ? { ...p, quantity: newQty === "" ? "" : Math.max(1, parseInt(newQty, 10) || 1) }
                    : p
            )
        );
    };

    const handleBlurSubProductQuantity = (productId) => {
        setSubProducts((prev) =>
            prev.map((p) =>
                p.id === productId && (!p.quantity || p.quantity < 1)
                    ? { ...p, quantity: 1 }
                    : p
            )
        );
    };

    // Dirty detection comparing to initial loader state
    const isDirty = Boolean(
        title.trim() !== data.title ||
        widgetTitle.trim() !== (data.widgetTitle || "") ||
        percentage !== data.percentage ||
        combinesWithOrder !== Boolean(data.combinesWith.orderDiscounts) ||
        combinesWithProduct !== Boolean(data.combinesWith.productDiscounts) ||
        combinesWithShipping !== Boolean(data.combinesWith.shippingDiscounts) ||
        startsAtDate !== (data.startsAtDate || data.startsAt || todayStr) ||
        startsAtTime !== (data.startsAtTime || "00:00:00") ||
        hasEndDate !== data.hasEndDate ||
        (hasEndDate && endsAtDate !== (data.endsAtDate || data.endsAt || "")) ||
        (hasEndDate && endsAtTime !== (data.endsAtTime || "23:59:59")) ||
        JSON.stringify(mainProducts.map((p) => ({
            id: p.id,
            quantity: Number(p.quantity) || 1,
            variants: (p.variants || []).map((v) => String(typeof v === "object" ? v.id : v)).sort(),
        }))) !==
        JSON.stringify(data.initialMainProducts.map((p) => ({
            id: p.id,
            quantity: Number(p.quantity) || 1,
            variants: (p.variants || []).map((v) => String(typeof v === "object" ? v.id : v)).sort(),
        }))) ||
        JSON.stringify(subProducts.map((p) => ({
            id: p.id,
            quantity: Number(p.quantity) || 1,
            variants: (p.variants || []).map((v) => String(typeof v === "object" ? v.id : v)).sort(),
        }))) !==
        JSON.stringify(data.initialSubProducts.map((p) => ({
            id: p.id,
            quantity: Number(p.quantity) || 1,
            variants: (p.variants || []).map((v) => String(typeof v === "object" ? v.id : v)).sort(),
        })))
    );

    const showSaveBar = (isDirty || isSubmitting) && !isRedirecting;

    useEffect(() => {
        if (isRedirecting) {
            setIsSaving(false);
            shopify.saveBar?.hide("edit-paired-offer-save-bar");
        }
    }, [isRedirecting, shopify]);

    useEffect(() => {
        if (navigation.state === "idle") {
            setIsSaving(false);
        }
    }, [navigation.state]);

    useEffect(() => {
        return () => {
            shopify.saveBar?.hide("edit-paired-offer-save-bar");
        };
    }, [shopify]);

    const handleDiscard = (e) => {
        e?.preventDefault?.();
        e?.stopPropagation?.();
        setTitle(data.title);
        setPercentage(data.percentage);
        setMainProducts(data.initialMainProducts);
        setSubProducts(data.initialSubProducts);
        setCombinesWithOrder(data.combinesWith.orderDiscounts || false);
        setCombinesWithProduct(data.combinesWith.productDiscounts || false);
        setCombinesWithShipping(data.combinesWith.shippingDiscounts || false);
        setStartsAtDate(data.startsAtDate || data.startsAt || todayStr);
        setStartsAtTime(data.startsAtTime || "00:00:00");
        setHasEndDate(data.hasEndDate);
        setEndsAtDate(data.endsAtDate || data.endsAt || "");
        setEndsAtTime(data.endsAtTime || "23:59:59");
        setIsSaving(false);
        shopify.saveBar?.hide("edit-paired-offer-save-bar");
    };

    useEffect(() => {
        if (actionData?.error) {
            setIsSaving(false);
            shopify.toast.show(actionData.error, { isError: true });
        }
    }, [actionData, shopify]);

    const handleSubmit = () => {
        if (!title.trim()) {
            shopify.toast.show("Please enter an offer title", { isError: true });
            return;
        }
        const pct = parseFloat(percentage);
        if (isNaN(pct) || pct <= 0 || pct > 100) {
            shopify.toast.show("Enter a discount between 1% and 100%", { isError: true });
            return;
        }
        if (mainProducts.length === 0) {
            shopify.toast.show("Select at least one main product", { isError: true });
            return;
        }
        if (subProducts.length === 0) {
            shopify.toast.show("Select at least one add-on product", { isError: true });
            return;
        }
        if (!startsAtDate || !startsAtDate.trim()) {
            shopify.toast.show("Please enter a start date", { isError: true });
            return;
        }

        if (hasEndDate && (!endsAtDate || !endsAtDate.trim())) {
            shopify.toast.show("Please enter an end date", { isError: true });
            return;
        }
        if (hasEndDate && endsAtDate && startsAtDate) {
            if (endsAtDate < startsAtDate) {
                shopify.toast.show("End date must be on or after start date", { isError: true });
                return;
            }
            if (endsAtDate === startsAtDate && endsAtTime <= startsAtTime) {
                shopify.toast.show("End time must be after start time on the same day", { isError: true });
                return;
            }
        }

        setIsSaving(true);

        const formData = new FormData();
        formData.append("intent", "update");
        formData.append("title", title);
        formData.append("widgetTitle", widgetTitle);
        formData.append("percentage", percentage);
        formData.append(
            "mainProductIds",
            JSON.stringify(mainProducts.map((p) => p.id))
        );
        formData.append(
            "subProductIds",
            JSON.stringify(subProducts.map((p) => p.id))
        );
        formData.append(
            "mainProducts",
            JSON.stringify(
                mainProducts.map((p) => ({
                    id: p.id,
                    quantity: Math.max(1, parseInt(p.quantity, 10) || 1),
                    variants: (p.variants || []).map((v) => ({ id: typeof v === "object" ? v.id : v })),
                }))
            )
        );
        formData.append(
            "subProducts",
            JSON.stringify(
                subProducts.map((p) => ({
                    id: p.id,
                    quantity: Math.max(1, parseInt(p.quantity, 10) || 1),
                    variants: (p.variants || []).map((v) => ({ id: typeof v === "object" ? v.id : v })),
                }))
            )
        );
        formData.append("combinesWithOrder", String(combinesWithOrder));
        formData.append("combinesWithProduct", String(combinesWithProduct));
        formData.append("combinesWithShipping", String(combinesWithShipping));
        formData.append("startsAtDate", startsAtDate);
        formData.append("startsAtTime", startsAtTime);
        formData.append("startsAt", startsAtDate);
        formData.append("hasEndDate", String(hasEndDate));
        if (hasEndDate && endsAtDate) {
            formData.append("endsAtDate", endsAtDate);
            formData.append("endsAtTime", endsAtTime);
            formData.append("endsAt", endsAtDate);
        }

        submit(formData, { method: "post" });
    };

    useEffect(() => {
        setTitle(data.title);
        setPercentage(data.percentage);
        setMainProducts(data.initialMainProducts);
        setSubProducts(data.initialSubProducts);
        setCombinesWithOrder(data.combinesWith.orderDiscounts || false);
        setCombinesWithProduct(data.combinesWith.productDiscounts || false);
        setCombinesWithShipping(data.combinesWith.shippingDiscounts || false);
        setStartsAtDate(data.startsAtDate || data.startsAt || todayStr);
        setStartsAtTime(data.startsAtTime || "00:00:00");
        setHasEndDate(data.hasEndDate);
        setEndsAtDate(data.endsAtDate || data.endsAt || "");
        setEndsAtTime(data.endsAtTime || "23:59:59");
        setIsSaving(false);
        shopify.saveBar?.hide("edit-paired-offer-save-bar");
    }, [data, todayStr, shopify]);

    const isDeactivatedOrExpired =
        data.shopifyStatus === "EXPIRED" ||
        (hasEndDate && endsAtDate && endsAtDate < todayStr);

    const handleDeactivateOffer = () => {
        setIsSaving(false);
        shopify.saveBar?.hide("edit-paired-offer-save-bar");
        const formData = new FormData();
        formData.append("intent", "deactivate");
        formData.append("discountNodeId", data.discountNodeId);
        submit(formData, { method: "post" });
    };

    const handleActivateOffer = () => {
        setIsSaving(false);
        shopify.saveBar?.hide("edit-paired-offer-save-bar");
        const formData = new FormData();
        formData.append("intent", "activate");
        formData.append("discountNodeId", data.discountNodeId);
        submit(formData, { method: "post" });
    };

    const handleDeleteOffer = () => {
        setIsSaving(false);
        shopify.saveBar?.hide("edit-paired-offer-save-bar");
        const formData = new FormData();
        formData.append("intent", "delete");
        formData.append("discountNodeId", data.discountNodeId);
        submit(formData, { method: "post" });
    };

    const effectiveStartsAtISO = startsAtDate ? dateToShopISO(startsAtDate, startsAtTime, data.shopTimezone) : null;
    const effectiveEndsAtISO = hasEndDate && endsAtDate ? dateToShopISO(endsAtDate, endsAtTime, data.shopTimezone) : null;

    const status = computeOfferStatus({
        startsAt: effectiveStartsAtISO,
        endsAt: effectiveEndsAtISO,
        status: data.shopifyStatus === "EXPIRED" ? "EXPIRED" : "ACTIVE",
    });
    const statusTone =
        status === "ACTIVE"
            ? "success"
            : status === "SCHEDULED"
                ? "warning"
                : "neutral";
    const statusLabel =
        status === "ACTIVE"
            ? "Active"
            : status === "SCHEDULED"
                ? "Scheduled"
                : "Expired";

    return (
        <s-page heading={`Edit Offer: ${title || data.title}`}>
            <s-link slot="breadcrumb-actions" href="/app/offers">
                All Discounts
            </s-link>

            {/* Official Polaris Web Component More Actions Menu */}
            <s-button
                slot="secondary-actions"
                commandFor="offer-actions"
                loading={isActivating ? "true" : undefined}
                disabled={isSubmitting ? "true" : undefined}
            >
                More actions
            </s-button>

            <s-menu
                id="offer-actions"
                accessibilityLabel="Offer actions"
            >
                {isDeactivatedOrExpired ? (
                    <s-button onClick={handleActivateOffer} loading={isActivating ? "true" : undefined} disabled={isSubmitting ? "true" : undefined}>
                        Activate
                    </s-button>
                ) : (
                    <s-button
                        commandFor="deactivate-offer-modal"
                        command="--show"
                        disabled={isSubmitting ? "true" : undefined}
                    >
                        Deactivate
                    </s-button>
                )}

                <s-button
                    tone="critical"
                    commandFor="delete-offer-modal"
                    command="--show"
                    disabled={isSubmitting ? "true" : undefined}
                >
                    Delete
                </s-button>
            </s-menu>

            {/* Deactivate Confirmation Modal */}
            <s-modal id="deactivate-offer-modal" heading="Deactivate offer?">
                <s-stack gap="base">
                    <s-paragraph>
                        Are you sure you want to deactivate <b>&ldquo;{title || data.title}&rdquo;</b>? Customers will no longer receive this discount at checkout.
                    </s-paragraph>
                    {isDirty && (
                        <s-paragraph tone="caution">
                            Note: Any unsaved changes you made will be discarded.
                        </s-paragraph>
                    )}
                </s-stack>

                <s-button
                    slot="primary-action"
                    variant="primary"
                    onClick={handleDeactivateOffer}
                    loading={isDeactivating ? "true" : undefined}
                    disabled={isSubmitting ? "true" : undefined}
                >
                    Deactivate
                </s-button>
                <s-button
                    slot="secondary-actions"
                    variant="secondary"
                    commandFor="deactivate-offer-modal"
                    command="--hide"
                    disabled={isSubmitting ? "true" : undefined}
                >
                    Cancel
                </s-button>
            </s-modal>

            {/* Delete Confirmation Modal */}
            <s-modal id="delete-offer-modal" heading="Delete offer?">
                <s-stack gap="base">
                    <s-paragraph>
                        Are you sure you want to delete <b>&ldquo;{title || data.title}&rdquo;</b>?
                    </s-paragraph>
                    <s-paragraph tone="critical">
                        This action cannot be undone.
                    </s-paragraph>
                </s-stack>

                <s-button
                    slot="primary-action"
                    variant="primary"
                    tone="critical"
                    onClick={handleDeleteOffer}
                    loading={isDeleting ? "true" : undefined}
                    disabled={isSubmitting ? "true" : undefined}
                >
                    Delete offer
                </s-button>
                <s-button
                    slot="secondary-actions"
                    variant="secondary"
                    commandFor="delete-offer-modal"
                    command="--hide"
                    disabled={isSubmitting ? "true" : undefined}
                >
                    Cancel
                </s-button>
            </s-modal>

            <SaveBar id="edit-paired-offer-save-bar" open={showSaveBar}>
                <button
                    type="button"
                    variant="primary"
                    onClick={handleSubmit}
                    loading={isSubmitting ? "true" : undefined}
                    disabled={isSubmitting ? "true" : undefined}
                >
                    Save
                </button>
                <button
                    type="button"
                    onClick={handleDiscard}
                    disabled={isSubmitting ? "true" : undefined}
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
                    {data.themeBlockStatus && (
                        <ThemeBlockStatusBanner
                            isBlockAdded={data.themeBlockStatus.isBlockAdded}
                            deepLinkUrl={data.themeBlockStatus.deepLinkUrl}
                            blockName={data.themeBlockStatus.blockName}
                            description={data.themeBlockStatus.description}
                        />
                    )}

                    {conflictBanner && (
                        <s-banner
                            tone="critical"
                            heading="Product already has an active offer"
                            dismissible
                            onDismiss={() => setConflictBanner(null)}
                        >
                            <s-paragraph>
                                {typeof conflictBanner === "object" ? conflictBanner.message : conflictBanner}
                            </s-paragraph>
                            {typeof conflictBanner === "object" && conflictBanner.url && (
                                <s-button slot="secondary-actions" href={conflictBanner.url}>
                                    View conflicting offer
                                </s-button>
                            )}
                        </s-banner>
                    )}

                    {/* Offer Details */}
                    <s-section heading="Offer details">
                        <s-grid
                            gridTemplateColumns="repeat(10, 1fr)"
                            gap="small"
                            justifyContent="center"
                        >
                            <s-grid-item gridColumn="span 7">
                                <s-text-field
                                    label="Offer name (shown at checkout)"
                                    name="title"
                                    placeholder="e.g. Phone + Charger Bundle 20% OFF"
                                    value={title}
                                    maxLength={60}
                                    onInput={(e) => setTitle(e.target.value.toUpperCase().slice(0, 60))}
                                    details={`Shown in UPPERCASE at checkout (${title.length}/60).`}
                                    required
                                ></s-text-field>
                            </s-grid-item>
                            <s-grid-item gridColumn="span 3">
                                <s-number-field
                                    label="Discount percentage"
                                    name="percentage"
                                    min="1"
                                    max="100"
                                    step="1"
                                    suffix="%"
                                    placeholder="10"
                                    value={percentage}
                                    onInput={(e) => setPercentage(e.target.value)}
                                ></s-number-field>
                            </s-grid-item>

                            <s-grid-item gridColumn="span 10">
                                <s-text-field
                                    label="Storefront heading"
                                    name="widgetTitle"
                                    placeholder="e.g. Frequently Bought Together (leave blank for default)"
                                    value={widgetTitle}
                                    maxLength={80}
                                    onInput={(e) => setWidgetTitle(e.target.value.slice(0, 80))}
                                    details="Custom heading shown above the bundle widget on the storefront for this offer."
                                ></s-text-field>
                            </s-grid-item>
                        </s-grid>
                    </s-section>

                    {/* 1. Main Products */}
                    <s-section heading="1. Choose main products">
                        <s-stack gap="base">
                            <s-paragraph tone="subdued">
                                Choose the primary product page(s) where this bundle will be displayed. When a customer views any of these product pages, the bundle widget will appear.
                            </s-paragraph>

                            <s-stack gap="base">
                                <s-stack background="subdued" padding="small" borderRadius="base" direction="inline" justifyContent="space-between" alignItems="center">
                                    <s-text weight="bold">
                                        {mainProducts.length} Main Product(s) selected
                                    </s-text>
                                    <s-button type="button" variant="primary" onClick={handleOpenMainProductPicker}>
                                        Browse Main Products
                                    </s-button>
                                </s-stack>

                                {mainProducts.length > 0 ? (
                                    <s-box>
                                        {mainProducts.map((p, idx) => (
                                            <div key={p.id}>
                                                {idx > 0 && <s-divider />}
                                                <s-box padding="small-300">
                                                    <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                                                        <s-stack direction="inline" gap="base" alignItems="center">
                                                            {p.image ? (
                                                                <s-thumbnail
                                                                    id={idx}
                                                                    src={p.image}
                                                                    alt={p.title}
                                                                    size="small"
                                                                />
                                                            ) : (
                                                                <s-thumbnail
                                                                    id={idx}
                                                                    alt={p.title}
                                                                    size="small"
                                                                />
                                                            )}
                                                            <s-stack gap="extra-tight">
                                                                <s-text weight="semibold">{p.title}</s-text>
                                                                {p.price && (
                                                                    <s-text tone="subdued" size="small">
                                                                        {formatCurrency(p.price, data.shopCurrency)}
                                                                    </s-text>
                                                                )}
                                                            </s-stack>
                                                        </s-stack>

                                                        <s-stack direction="inline" gap="small" alignItems="center">
                                                            <s-text tone="subdued" size="small" weight="medium">
                                                                Qty:
                                                            </s-text>
                                                            <div style={{ width: "80px" }}>
                                                                <s-number-field
                                                                    // label="Quantity"
                                                                    label-hidden
                                                                    min="1"
                                                                    step="1"
                                                                    value={String(p.quantity ?? 1)}
                                                                    onInput={(e) => updateMainProductQuantity(p.id, e.target.value)}
                                                                    onBlur={() => handleBlurMainProductQuantity(p.id)}
                                                                ></s-number-field>
                                                            </div>
                                                            <s-button
                                                                type="button"
                                                                variant="primary" tone="critical"
                                                                icon="delete"
                                                                accessibilityLabel={`Remove ${p.title}`}
                                                                onClick={(e) => {
                                                                    e.preventDefault();
                                                                    e.stopPropagation();
                                                                    removeMainProduct(p.id);
                                                                }}
                                                            />
                                                        </s-stack>
                                                    </s-stack>
                                                </s-box>
                                            </div>
                                        ))}
                                    </s-box>
                                ) : (
                                    <s-paragraph tone="subdued">
                                        No main products selected yet. Click &quot;Browse Main Products&quot; to pick.
                                    </s-paragraph>
                                )}
                            </s-stack>
                        </s-stack>
                    </s-section>

                    {/* 2. Sub Products */}
                    <s-section heading="2. Choose add-on products">
                        <s-stack gap="base">
                            <s-paragraph tone="subdued">
                                Choose the companion/accessory product(s) bundled with the main product. All selected companion products will be displayed together in the storefront bundle widget.
                            </s-paragraph>

                            <s-stack gap="base">
                                <s-stack background="subdued" padding="small" borderRadius="base" direction="inline" justifyContent="space-between" alignItems="center">
                                    <s-text weight="bold">
                                        {subProducts.length} Sub Product(s) selected
                                    </s-text>
                                    <s-button type="button" variant="primary" onClick={handleOpenSubProductPicker}>
                                        Browse Sub Products
                                    </s-button>
                                </s-stack>

                                {subProducts.length > 0 ? (
                                    <s-box>
                                        {subProducts.map((p, idx) => (
                                            <div key={p.id}>
                                                {idx > 0 && <s-divider />}
                                                <s-box padding="small-300">
                                                    <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                                                        <s-stack direction="inline" gap="base" alignItems="center">
                                                            {p.image ? (
                                                                <s-thumbnail
                                                                    id={idx}
                                                                    src={p.image}
                                                                    alt={p.title}
                                                                    size="small"
                                                                />
                                                            ) : (
                                                                <s-thumbnail
                                                                    id={idx}
                                                                    alt={p.title}
                                                                    size="small"
                                                                />
                                                            )}
                                                            <s-stack gap="extra-tight">
                                                                <s-text weight="semibold">{p.title}</s-text>
                                                                {p.price && (
                                                                    <s-text tone="subdued" size="small">
                                                                        {formatCurrency(p.price, data.shopCurrency)}
                                                                    </s-text>
                                                                )}
                                                            </s-stack>
                                                        </s-stack>

                                                        <s-stack direction="inline" gap="small" alignItems="center">
                                                            <s-text tone="subdued" size="small" weight="medium">
                                                                Qty:
                                                            </s-text>
                                                            <div style={{ width: "80px" }}>
                                                                <s-number-field
                                                                    //   label="Quantity"
                                                                    label-hidden
                                                                    min="1"
                                                                    step="1"
                                                                    value={String(p.quantity ?? 1)}
                                                                    onInput={(e) => updateSubProductQuantity(p.id, e.target.value)}
                                                                    onBlur={() => handleBlurSubProductQuantity(p.id)}
                                                                ></s-number-field>
                                                            </div>
                                                            <s-button
                                                                type="button"
                                                                variant="primary" tone="critical"
                                                                icon="delete"
                                                                accessibilityLabel={`Remove ${p.title}`}
                                                                onClick={(e) => {
                                                                    e.preventDefault();
                                                                    e.stopPropagation();
                                                                    removeSubProduct(p.id);
                                                                }}
                                                            />
                                                        </s-stack>
                                                    </s-stack>
                                                </s-box>
                                            </div>
                                        ))}
                                    </s-box>
                                ) : (
                                    <s-paragraph tone="subdued">
                                        No sub products selected yet. Click &quot;Browse Sub Products&quot; to pick.
                                    </s-paragraph>
                                )}
                            </s-stack>
                        </s-stack>
                    </s-section>

                    {/* Active Dates */}
                    <OfferScheduleSection
                        shopTimezone={data.shopTimezone}
                        timezoneAbbr={tzAbbr}
                        todayStr={minStartDate}
                        minStartDate={minStartDate}
                        startsAtDate={startsAtDate}
                        onStartsAtDateChange={setStartsAtDate}
                        startsAtTime={startsAtTime}
                        onStartsAtTimeChange={setStartsAtTime}
                        hasEndDate={hasEndDate}
                        onHasEndDateChange={setHasEndDate}
                        endsAtDate={endsAtDate}
                        onEndsAtDateChange={setEndsAtDate}
                        endsAtTime={endsAtTime}
                        onEndsAtTimeChange={setEndsAtTime}
                        startTimeOptions={startTimeOptions}
                        endTimeOptions={endTimeOptions}
                    />

                    {/* Combinations */}
                    <s-section heading="Combinations">
                        <s-grid
                            gridTemplateColumns="auto minmax(0, 1fr)"
                            gap="base"
                            alignItems="start"
                        >
                            <s-box
                                padding="small"
                                background="subdued"
                                borderRadius="base"
                            >
                                <s-icon type="settings" />
                            </s-box>

                            <s-stack gap="small-100">
                                <s-heading type="strong">
                                    Managed store-wide in App Settings
                                </s-heading>

                                <s-paragraph color="subdued">
                                    Discount combinations (Product, Order, and Shipping)
                                    apply globally across all offers. You can configure
                                    them anytime in{" "}
                                    <s-link href="/app/settings">
                                        Settings → Combinations
                                    </s-link>.
                                </s-paragraph>
                            </s-stack>
                        </s-grid>
                    </s-section>

                </s-stack>
            </form>



            {/* Right side Sidebar: Summary in slot="aside" */}
            <s-section slot="aside" heading="Summary">
                <s-badge slot="supplemental" tone={statusTone}>
                    {statusLabel}
                </s-badge>
                <s-stack gap="base">
                    <s-stack gap="tight">
                        <s-text weight="bold">Offer title</s-text>
                        <s-paragraph tone={title.trim() ? "default" : "subdued"}>
                            {title.trim() || "No title set"}
                        </s-paragraph>
                    </s-stack>

                    <s-stack gap="tight">
                        <s-text weight="bold">Discount value</s-text>
                        <s-paragraph tone="subdued">
                            • {percentage ? `${percentage}% off order subtotal` : "No discount value set"}
                        </s-paragraph>
                    </s-stack>

                    <s-stack gap="tight">
                        <s-text weight="bold">Target products (Main)</s-text>
                        {mainProducts.length > 0 ? (
                            mainProducts.map((p) => (
                                <s-paragraph key={p.id} tone="subdued">
                                    • {p.quantity || 1}x {p.title}
                                </s-paragraph>
                            ))
                        ) : (
                            <s-paragraph tone="subdued">• No main products selected</s-paragraph>
                        )}
                    </s-stack>

                    <s-stack gap="tight">
                        <s-text weight="bold">Offer products (Sub / Add-on)</s-text>
                        {subProducts.length > 0 ? (
                            subProducts.map((p) => (
                                <s-paragraph key={p.id} tone="subdued">
                                    • {p.quantity || 1}x {p.title}
                                </s-paragraph>
                            ))
                        ) : (
                            <s-paragraph tone="subdued">• No sub products selected</s-paragraph>
                        )}
                    </s-stack>

                    <s-stack gap="tight">
                        <s-text weight="bold">Combinations</s-text>
                        <s-paragraph tone="subdued">
                            • Managed store-wide in <s-link href="/app/settings">Settings</s-link>
                        </s-paragraph>
                    </s-stack>

                    <s-stack gap="tight">
                        <s-text weight="bold">Active dates</s-text>
                        <s-paragraph tone="subdued">
                            • Starts {startsAtDate || todayStr} at {formatTime12h(startsAtTime)} ({tzAbbr})
                            {hasEndDate && endsAtDate ? ` • Ends ${endsAtDate} at ${formatTime12h(endsAtTime)} (${tzAbbr})` : ""}
                        </s-paragraph>
                    </s-stack>

                    <s-stack background="subdued" padding="small" borderRadius="base" gap="small">
                        <s-text size="small" weight="bold">How it applies:</s-text>
                        <s-paragraph size="small" tone="subdued">
                            When a customer adds the required quantity of Main and Sub products to cart, {percentage || "0"}% discount will be applied automatically at checkout.
                        </s-paragraph>
                    </s-stack>
                </s-stack>
            </s-section>

            {/* Live Widget Preview */}
            <WidgetPreview
                title={title}
                widgetTitle={widgetTitle}
                percentage={percentage}
                mainProducts={mainProducts}
                subProducts={subProducts}
                shopDomain={data.shop}
                shopCurrency={data.shopCurrency}
                widgetSettings={data.widgetSettings}
            />

            {/* Performance & Usage Analytics */}
            <s-section slot="aside" heading="Performance">
                <s-stack gap="base">
                    <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                        <s-text tone="subdued">Times used</s-text>
                        <s-text weight="bold">{data.analytics?.usageCount || 0} times</s-text>
                    </s-stack>
                    <s-divider />
                    <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                        <s-text tone="subdued">Total sales</s-text>
                        <s-text weight="bold">{formatCurrency(data.analytics?.totalRevenue || 0, data.shopCurrency)}</s-text>
                    </s-stack>
                    <s-divider />
                    <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                        <s-text tone="subdued">Total discount</s-text>
                        <s-text weight="bold">{formatCurrency(data.analytics?.totalDiscountAmount || 0, data.shopCurrency)}</s-text>
                    </s-stack>
                </s-stack>
            </s-section>
        </s-page>
    );
}
export default function PairedProductsForm({ mode = "create", ...loaderData }) {
  return mode === "edit" ? (
    <PairedProductsEdit {...loaderData} />
  ) : (
    <CreatePairedProductsOffer {...loaderData} />
  );
}
