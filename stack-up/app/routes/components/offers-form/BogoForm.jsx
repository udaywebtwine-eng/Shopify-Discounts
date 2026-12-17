/* eslint-disable react/prop-types, jsx-a11y/label-has-associated-control, jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */
import { useState, useMemo, useEffect, useRef } from "react";
import {
  useActionData,
  useNavigation,
  useSubmit,
  useSearchParams,
} from "react-router";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import {
  getShopTodayDate,
  formatTime12h,
  generateTimeOptions,
} from "../../../utils/timezone";
import BogoWidgetPreview from "../Preview/BogoWidgetPreview";
import { formatMoney } from "../../../utils/currency";
import ThemeBlockStatusBanner from "../ThemeBlockStatusBanner";
import OfferScheduleSection from "../time-schedule/OfferScheduleSection";

function getCurrencySymbol(code) {
  if (!code) return "";
  try {
    const parts = new Intl.NumberFormat("en-US", { style: "currency", currency: code }).formatToParts(0);
    const part = parts.find((p) => p.type === "currency");
    return part ? part.value : code;
  } catch {
    return code;
  }
}

export default function BogoForm({
  mode = "create",
  offer = null,
  shopTimezone,
  timezoneAbbr,
  shop,
  shopCurrency = "",
  usedMainProducts = [],
  widgetSettings = null,
  themeBlockStatus = null,
  nextOfferNumber = 1,
}) {
  const isEdit = mode === "edit";
  const createDefaultTitle = `Automatic BOGO & Buy X Get Y - #${nextOfferNumber}`;

  const actionData = useActionData();
  const navigation = useNavigation();
  const submit = useSubmit();
  const [searchParams, setSearchParams] = useSearchParams();
  const shopify = useAppBridge();

  const isSubmitting = navigation.state === "submitting";
  const currencySymbol = useMemo(() => getCurrencySymbol(shopCurrency), [shopCurrency]);
  const submittingIntent = navigation.formData?.get("intent");
  const isDeactivating = isEdit && isSubmitting && submittingIntent === "deactivate";
  const isDeleting = isEdit && isSubmitting && submittingIntent === "delete";
  const isActivating = isEdit && isSubmitting && submittingIntent === "activate";

  const lastHandledActionRef = useRef(null);

  // Handle toast notifications & modal hides based on query params
  useEffect(() => {
    if (!isEdit) return;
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
      setHasEndDate(Boolean(offer?.hasEndDate));
      setEndsAtDate(offer?.endsAtDate || "");
      setEndsAtTime(offer?.endsAtTime || "23:59:59");
      shopify.toast.show("Offer activated successfully!");
      if (searchParams.has("activated")) {
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete("activated");
          return next;
        }, { replace: true });
      }
    }
    if (actionSuccess === "saved" || searchParams.get("saved") === "true" || searchParams.get("updated") === "true") {
      shopify.toast.show("Offer updated successfully!");
      if (searchParams.has("saved") || searchParams.has("updated")) {
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete("saved");
          next.delete("updated");
          return next;
        }, { replace: true });
      }
    }
  }, [isEdit, actionData, searchParams, shopify, setSearchParams, offer]);

  const [title, setTitle] = useState(isEdit ? (offer?.title || "") : "");
  const [widgetTitle, setWidgetTitle] = useState(isEdit ? (offer?.widgetTitle || "") : "");
  const [dealType, setDealType] = useState(isEdit ? (offer?.dealType || "BOGO") : "BUY_X_GET_Y");
  const [bogoSameItem, setBogoSameItem] = useState(isEdit ? (offer?.sameItem !== false) : true);
  const [buyQty, setBuyQty] = useState(isEdit ? (offer?.buyQty || 1) : 1);
  const [getQty, setGetQty] = useState(isEdit ? (offer?.getQty || 1) : 1);
  const [discountType, setDiscountType] = useState(isEdit ? (offer?.discountType || "PERCENTAGE") : "PERCENTAGE");
  const [discountValue, setDiscountValue] = useState(isEdit ? (offer?.discountValue ?? 100) : 50);

  const [buyProducts, setBuyProducts] = useState(isEdit ? (offer?.buyProducts || []) : []);
  const [getProducts, setGetProducts] = useState(isEdit ? (offer?.getProducts || []) : []);

  const todayStr = useMemo(() => getShopTodayDate(shopTimezone), [shopTimezone]);
  const [startsAtDate, setStartsAtDate] = useState(isEdit ? (offer?.startsAtDate || "") : todayStr);
  const [startsAtTime, setStartsAtTime] = useState(isEdit ? (offer?.startsAtTime || "00:00:00") : "00:00:00");
  const [hasEndDate, setHasEndDate] = useState(isEdit ? (offer?.hasEndDate || false) : false);
  const [endsAtDate, setEndsAtDate] = useState(isEdit ? (offer?.endsAtDate || "") : "");
  const [endsAtTime, setEndsAtTime] = useState(isEdit ? (offer?.endsAtTime || "23:59:59") : "23:59:59");

  const [conflictBanner, setConflictBanner] = useState(null);

  const timeOptions = useMemo(() => generateTimeOptions(), []);

  const handleDealTypeChange = (newType) => {
    setDealType(newType);
    if (newType === "BOGO") {
      setBuyQty(1);
      setGetQty(1);
      setDiscountType("PERCENTAGE");
      setDiscountValue(100);
    } else if (newType === "BUY_X_GET_X") {
      if (discountValue === 0) setDiscountValue(100);
    }
  };

  const handleOpenBuyProductPicker = async () => {
    try {
      const selection = buyProducts.map((p) => ({ id: p.id }));
      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        action: "select",
        filter: { archived: false, draft: false, query: "status:active" },
        selectionIds: selection,
      });

      if (selected && Array.isArray(selected)) {
        const usedIdMap = new Map((usedMainProducts || []).map((u) => [u.numericId, u]));
        const conflictingItems = [];
        const validSelected = [];

        const isExpiredOffer = isEdit && (offer?.computedStatus === "EXPIRED" || offer?.status === "EXPIRED" || offer?.status === "DEACTIVATED");

        selected.forEach((p) => {
          const numId = String(p.id).split("/").pop();
          if (usedIdMap.has(numId)) {
            const conflict = usedIdMap.get(numId);
            conflictingItems.push(`"${p.title}" (in offer: "${conflict.offerTitle}")`);
            if (isExpiredOffer) {
              validSelected.push(p);
            }
          } else {
            validSelected.push(p);
          }
        });

        if (conflictingItems.length > 0) {
          setConflictBanner({
            message: `${conflictingItems.join(", ")} already has an active offer. A product can only have one active offer at a time.`,
          });
        } else {
          setConflictBanner(null);
        }

        setBuyProducts(
          validSelected.map((p) => {
            const image =
              p.images?.[0]?.originalSrc ||
              p.images?.[0]?.src ||
              p.featuredImage?.url ||
              p.image?.src ||
              "";
            const rawPrice = p.variants?.[0]?.price ?? p.price ?? "";
            const price = rawPrice
              ? (String(rawPrice).startsWith("$") ? String(rawPrice) : `$${rawPrice}`)
              : "";
            return {
              id: p.id,
              title: p.title,
              handle: p.handle || "",
              image,
              price,
              variants: p.variants ? p.variants.map((v) => ({ id: v.id, title: v.title, price: v.price })) : [],
            };
          })
        );
      }
    } catch (err) {
      console.warn("[BogoEdit] Resource picker error:", err);
    }
  };

  const handleOpenGetProductPicker = async () => {
    try {
      const selection = getProducts.map((p) => ({ id: p.id }));
      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: false,
        action: "select",
        filter: { archived: false, draft: false, query: "status:active" },
        selectionIds: selection,
      });

      if (selected && Array.isArray(selected) && selected.length > 0) {
        const p = selected[0];
        const image =
          p.images?.[0]?.originalSrc ||
          p.images?.[0]?.src ||
          p.featuredImage?.url ||
          p.image?.src ||
          "";
        const rawPrice = p.variants?.[0]?.price ?? p.price ?? "";
        const price = rawPrice
          ? (String(rawPrice).startsWith("$") ? String(rawPrice) : `$${rawPrice}`)
          : "";

        setGetProducts([
          {
            id: p.id,
            title: p.title,
            handle: p.handle || "",
            image,
            price,
            variants: p.variants ? p.variants.map((v) => ({ id: v.id, title: v.title, price: v.price })) : [],
          },
        ]);
      }
    } catch (err) {
      console.warn("[BogoEdit] Reward picker error:", err);
    }
  };

  const handleRemoveBuyProduct = (productId) => {
    setBuyProducts(buyProducts.filter((p) => p.id !== productId));
  };

  const handleRemoveAllBuyProducts = () => {
    setBuyProducts([]);
  };

  const handleRemoveGetProduct = () => {
    setGetProducts([]);
  };

  const isDirty = useMemo(() => {
    if (!isEdit) {
      return (
        buyProducts.length > 0 ||
        getProducts.length > 0 ||
        title.trim() !== "" ||
        widgetTitle !== "" ||
        dealType !== "BUY_X_GET_Y" ||
        bogoSameItem !== true ||
        buyQty !== 1 ||
        getQty !== 1 ||
        discountType !== "PERCENTAGE" ||
        discountValue !== 50 ||
        startsAtDate !== todayStr ||
        startsAtTime !== "00:00:00" ||
        hasEndDate ||
        endsAtDate !== "" ||
        endsAtTime !== "23:59:59"
      );
    }
    return (
      title !== offer?.title ||
      widgetTitle !== (offer?.widgetTitle || "") ||
      dealType !== offer?.dealType ||
      bogoSameItem !== (offer?.sameItem !== false) ||
      buyQty !== offer?.buyQty ||
      getQty !== offer?.getQty ||
      discountType !== offer?.discountType ||
      discountValue !== offer?.discountValue ||
      startsAtDate !== offer?.startsAtDate ||
      startsAtTime !== (offer?.startsAtTime || "00:00:00") ||
      hasEndDate !== offer?.hasEndDate ||
      endsAtDate !== (offer?.endsAtDate || "") ||
      endsAtTime !== (offer?.endsAtTime || "23:59:59") ||
      JSON.stringify(buyProducts) !== JSON.stringify(offer?.buyProducts || []) ||
      JSON.stringify(getProducts) !== JSON.stringify(offer?.getProducts || [])
    );
  }, [isEdit, offer, createDefaultTitle, title, widgetTitle, dealType, bogoSameItem, buyQty, getQty, discountType, discountValue, startsAtDate, startsAtTime, todayStr, hasEndDate, endsAtDate, endsAtTime, buyProducts, getProducts]);

  const handleSubmit = () => {
    const formData = new FormData();
    if (isEdit) formData.append("intent", "update");
    formData.append("title", title);
    formData.append("widgetTitle", widgetTitle);
    formData.append("dealType", dealType);
    formData.append("bogoSameItem", String(bogoSameItem));
    formData.append("buyQty", String(buyQty));
    formData.append("getQty", String(getQty));
    formData.append("discountType", discountType);
    formData.append("discountValue", String(discountValue));
    formData.append("buyProducts", JSON.stringify(buyProducts));
    formData.append("getProducts", JSON.stringify(getProducts));
    if (!isEdit) formData.append("status", "ACTIVE");
    formData.append("startsAtDate", startsAtDate);
    formData.append("startsAtTime", startsAtTime);
    formData.append("hasEndDate", String(hasEndDate));
    if (hasEndDate && endsAtDate) {
      formData.append("endsAtDate", endsAtDate);
      formData.append("endsAtTime", endsAtTime);
    }

    submit(formData, { method: "post" });
  };

  const handleDiscard = () => {
    if (isEdit) {
      setTitle(offer?.title || "");
      setWidgetTitle(offer?.widgetTitle || "");
      setDealType(offer?.dealType || "BOGO");
      setBogoSameItem(offer?.sameItem !== false);
      setBuyQty(offer?.buyQty || 1);
      setGetQty(offer?.getQty || 1);
      setDiscountType(offer?.discountType || "PERCENTAGE");
      setDiscountValue(offer?.discountValue ?? 100);
      setBuyProducts(offer?.buyProducts || []);
      setGetProducts(offer?.getProducts || []);
      setStartsAtDate(offer?.startsAtDate || todayStr);
      setStartsAtTime(offer?.startsAtTime || "00:00:00");
      setHasEndDate(offer?.hasEndDate || false);
      setEndsAtDate(offer?.endsAtDate || "");
      setEndsAtTime(offer?.endsAtTime || "23:59:59");
    } else {
      setDealType("BUY_X_GET_Y");
      setBogoSameItem(true);
      setBuyQty(1);
      setGetQty(1);
      setDiscountType("PERCENTAGE");
      setDiscountValue(50);
      setTitle("");
      setWidgetTitle("");
      setBuyProducts([]);
      setGetProducts([]);
      setStartsAtDate(todayStr);
      setStartsAtTime("00:00:00");
      setHasEndDate(false);
      setEndsAtDate("");
      setEndsAtTime("23:59:59");
    }
    setConflictBanner(null);
  };

  const isDeactivatedOrExpired = isEdit && offer?.status !== "ACTIVE";

  const handleDeactivateOffer = () => {
    const fd = new FormData();
    fd.append("intent", "deactivate");
    submit(fd, { method: "post" });
  };

  const handleActivateOffer = () => {
    const fd = new FormData();
    fd.append("intent", "activate");
    submit(fd, { method: "post" });
  };

  const handleDeleteOffer = () => {
    const fd = new FormData();
    fd.append("intent", "delete");
    submit(fd, { method: "post" });
  };

  return (
    <s-page heading={isEdit ? `Edit BOGO & Buy X Get Y Offer: ${title}` : "Create BOGO & Buy X Get Y Offer"}>
      <s-link slot="breadcrumb-actions" href="/app/offers">
        All Discounts
      </s-link>

{isEdit && (<>
      {/* Polaris Web Component More Actions Menu */}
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
            Are you sure you want to deactivate <b>&ldquo;{title || offer.title}&rdquo;</b>? Customers will no longer receive this discount at checkout.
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
            Are you sure you want to delete <b>&ldquo;{title || offer.title}&rdquo;</b>?
          </s-paragraph>
          <s-paragraph tone="critical">
            This action cannot be undone.
          </s-paragraph>
        </s-stack>

        <s-button
          slot="primary-action"
          variant="primary"
          tone="critical"
          commandFor="delete-offer-modal"
          command="--hide"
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


      </>)}

      <SaveBar id={isEdit ? "bogo-edit-save-bar" : "bogo-create-save-bar"} open={isDirty}>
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
          {isEdit && themeBlockStatus && (
            <ThemeBlockStatusBanner
              isBlockAdded={themeBlockStatus.isBlockAdded}
              deepLinkUrl={themeBlockStatus.deepLinkUrl}
              blockName={themeBlockStatus.blockName}
              description={themeBlockStatus.description}
            />
          )}

          {actionData?.error && (
            <s-banner tone="critical" heading={isEdit ? "Could not save offer" : "Could not create offer"}>
              <s-paragraph>{actionData.error}</s-paragraph>
            </s-banner>
          )}

          {conflictBanner && (
            <s-banner
              tone="critical"
              heading="Product already in another offer"
              dismissible
              onDismiss={() => setConflictBanner(null)}
            >
              <s-paragraph>{conflictBanner.message}</s-paragraph>
            </s-banner>
          )}

          {/* Section: Offer Details */}
          <s-section heading="Offer details">
            <s-grid gridTemplateColumns="repeat(10, 1fr)" gap="small" justifyContent="center">
              <s-grid-item gridColumn="span 10">
                <s-text-field
                  label="Offer name (shown at checkout)"
                  name="title"
                  placeholder="e.g. Buy 1 Get 1 Free (Special BOGO Deal)"
                  value={title}
                  maxLength={60}
                  onInput={(e) => setTitle(e.target.value.toUpperCase().slice(0, 60))}
                  details={`Shown in UPPERCASE at checkout (${title.length}/60).`}
                  required
                />
              </s-grid-item>

              <s-grid-item gridColumn="span 10">
                <s-text-field
                  label="Storefront heading"
                  name="widgetTitle"
                  placeholder={
                    dealType === "BOGO"
                      ? "e.g. Buy 1 Get 1 with 100% off (leave blank for default)"
                      : discountType === "FIXED_AMOUNT"
                        ? `e.g. Buy ${buyQty} Get ${getQty} with ${currencySymbol}${discountValue || 10} off (leave blank for default)`
                        : `e.g. Buy ${buyQty} Get ${getQty} with ${discountValue || 50}% off (leave blank for default)`
                  }
                  value={widgetTitle}
                  maxLength={80}
                  onInput={(e) => setWidgetTitle(e.target.value.slice(0, 80))}
                  details="Custom heading shown above the BOGO widget on the storefront for this offer."
                />
              </s-grid-item>
            </s-grid>
          </s-section>

          {/* Section: 1. Promotion Type */}
          <s-section heading="1. Promotion Type">
            <s-paragraph tone="subdued">
              Choose the promotional mechanics for this campaign.
            </s-paragraph>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginTop: "10px" }}>
              <label
                onClick={() => handleDealTypeChange("BUY_X_GET_Y")}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "10px",
                  padding: "12px",
                  borderRadius: "8px",
                  border: `1.5px solid ${dealType === "BUY_X_GET_Y" ? "#111827" : "#e5e7eb"}`,
                  background: dealType === "BUY_X_GET_Y" ? "#f9fafb" : "#ffffff",
                  cursor: "pointer",
                }}
              >
                <input
                  type="radio"
                  name="dealTypeRadio"
                  checked={dealType === "BUY_X_GET_Y"}
                  onChange={() => handleDealTypeChange("BUY_X_GET_Y")}
                  style={{ marginTop: "3px", accentColor: "#111827" }}
                />
                <div>
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "#111827" }}>
                    Buy X, Get Y (Different products)
                  </div>
                  <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
                    Customer buys a set quantity and gets a different product at a discount or free.
                  </div>
                </div>
              </label>

              <label
                onClick={() => handleDealTypeChange("BUY_X_GET_X")}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "10px",
                  padding: "12px",
                  borderRadius: "8px",
                  border: `1.5px solid ${dealType === "BUY_X_GET_X" ? "#111827" : "#e5e7eb"}`,
                  background: dealType === "BUY_X_GET_X" ? "#f9fafb" : "#ffffff",
                  cursor: "pointer",
                }}
              >
                <input
                  type="radio"
                  name="dealTypeRadio"
                  checked={dealType === "BUY_X_GET_X"}
                  onChange={() => handleDealTypeChange("BUY_X_GET_X")}
                  style={{ marginTop: "3px", accentColor: "#111827" }}
                />
                <div>
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "#111827" }}>
                    Buy X, Get X (Same product reward)
                  </div>
                  <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
                    Customers buy a set quantity and get more from the same product with a reward.
                  </div>
                </div>
              </label>

              <label
                onClick={() => handleDealTypeChange("BOGO")}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "10px",
                  padding: "12px",
                  borderRadius: "8px",
                  border: `1.5px solid ${dealType === "BOGO" ? "#111827" : "#e5e7eb"}`,
                  background: dealType === "BOGO" ? "#f9fafb" : "#ffffff",
                  cursor: "pointer",
                }}
              >
                <input
                  type="radio"
                  name="dealTypeRadio"
                  checked={dealType === "BOGO"}
                  onChange={() => handleDealTypeChange("BOGO")}
                  style={{ marginTop: "3px", accentColor: "#111827" }}
                />
                <div>
                  <div style={{ fontWeight: 600, fontSize: "14px", color: "#111827" }}>
                    Buy One Get One (BOGO)
                  </div>
                  <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
                    Customer buys 1 item and gets 1 item 100% free (same or another product).
                  </div>
                </div>
              </label>
            </div>
          </s-section>

          {/* Section: 2. Customer Buy (X) */}
          <s-section heading="2. Customer Buy (X)">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Choose the product page(s) where customers purchase the qualifying trigger item(s).
              </s-paragraph>

              <div style={{ display: "flex", gap: "12px", alignItems: "flex-end" }}>
                <div style={{ width: "130px" }}>
                  <s-number-field
                    label="Buy quantity"
                    value={String(buyQty)}
                    min="1"
                    disabled={dealType === "BOGO" ? "true" : undefined}
                    onInput={(e) => setBuyQty(Math.max(1, parseInt(e.target.value || "1", 10)))}
                  />
                </div>
              </div>

              {/* Browse Bar */}
              <s-stack
                background="subdued"
                padding="small"
                borderRadius="base"
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
              >
                <s-stack direction="inline" gap="small" alignItems="center">
                  <s-text weight="bold">
                    {buyProducts.length} Product(s) selected
                  </s-text>
                  {buyProducts.length > 1 && (
                    <s-button
                      type="button"
                      variant="plain"
                      tone="critical"
                      onClick={handleRemoveAllBuyProducts}
                    >
                      Remove all
                    </s-button>
                  )}
                </s-stack>
                <s-button type="button" variant="primary" onClick={handleOpenBuyProductPicker}>
                  Browse Products
                </s-button>
              </s-stack>

              {/* Selected Buy Products List */}
              {buyProducts.length > 0 ? (
                <s-box>
                  {buyProducts.map((p, idx) => (
                    <div key={p.id}>
                      {idx > 0 && <s-divider />}
                      <s-box padding="small-300">
                        <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                          <s-stack direction="inline" gap="base" alignItems="center">
                            <img
                              src={p.image || "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-lifestyle-1_large.png"}
                              alt={p.title}
                              style={{ width: "42px", height: "42px", objectFit: "cover", borderRadius: "4px" }}
                            />
                            <s-stack gap="extra-tight">
                              <s-text weight="semibold">{p.title}</s-text>
                              {p.price && (
                                <s-text tone="subdued" size="small">
                                  {formatMoney(p.price, shopCurrency)}
                                </s-text>
                              )}
                            </s-stack>
                          </s-stack>

                          <s-button
                            type="button"
                            variant="primary"
                            tone="critical"
                            icon="delete"
                            accessibilityLabel={`Remove ${p.title}`}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              handleRemoveBuyProduct(p.id);
                            }}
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
          </s-section>

          {/* Section: 3. Customer Get (Y) */}
          <s-section heading="3. Customer Get (Y)">
            <s-stack gap="base">
              {dealType === "BUY_X_GET_Y" ? (
                <>
                  <s-paragraph tone="subdued">
                    Choose the companion/reward product customer receives at a discount or free.
                  </s-paragraph>

                  <div style={{ width: "130px" }}>
                    <s-number-field
                      label="Get quantity"
                      value={String(getQty)}
                      min="1"
                      onInput={(e) => setGetQty(Math.max(1, parseInt(e.target.value || "1", 10)))}
                    />
                  </div>
                </>
              ) : dealType === "BUY_X_GET_X" ? (
                <div>
                  <s-paragraph tone="subdued">
                    Get items automatically match the same product as the Buy items.
                  </s-paragraph>
                  <div style={{ width: "130px", marginTop: "12px" }}>
                    <s-number-field
                      label="Get quantity"
                      value={String(getQty)}
                      min="1"
                      onInput={(e) => setGetQty(Math.max(1, parseInt(e.target.value || "1", 10)))}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <s-paragraph tone="subdued">
                    Choose whether the free item is the same product or a different product (Buy 1, Get 1 Free).
                  </s-paragraph>

                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                    <label
                      onClick={() => setBogoSameItem(true)}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "8px",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        border: `1.5px solid ${bogoSameItem ? "#111827" : "#e5e7eb"}`,
                        background: bogoSameItem ? "#f9fafb" : "#ffffff",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="radio"
                        name="bogoRewardMode"
                        checked={bogoSameItem}
                        onChange={() => setBogoSameItem(true)}
                        style={{ marginTop: "3px", accentColor: "#111827" }}
                      />
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "13px", color: "#111827" }}>
                          Same product
                        </div>
                        <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
                          Free item matches the purchased product.
                        </div>
                      </div>
                    </label>

                    <label
                      onClick={() => setBogoSameItem(false)}
                      style={{
                        display: "flex",
                        alignItems: "flex-start",
                        gap: "8px",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        border: `1.5px solid ${!bogoSameItem ? "#111827" : "#e5e7eb"}`,
                        background: !bogoSameItem ? "#f9fafb" : "#ffffff",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="radio"
                        name="bogoRewardMode"
                        checked={!bogoSameItem}
                        onChange={() => setBogoSameItem(false)}
                        style={{ marginTop: "3px", accentColor: "#111827" }}
                      />
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "13px", color: "#111827" }}>
                          Another product
                        </div>
                        <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
                          Pick a different product to give 100% free.
                        </div>
                      </div>
                    </label>
                  </div>

                  <div style={{ width: "130px" }}>
                    <s-number-field
                      label="Get quantity"
                      value="1"
                      disabled="true"
                    />
                  </div>
                </>
              )}

              {(dealType === "BUY_X_GET_Y" || (dealType === "BOGO" && !bogoSameItem)) && (
                <>
                  <s-stack
                    background="subdued"
                    padding="small"
                    borderRadius="base"
                    direction="inline"
                    justifyContent="space-between"
                    alignItems="center"
                  >
                    <s-text weight="bold">
                      {getProducts.length} Reward Product selected
                    </s-text>
                    <s-button type="button" variant="primary" onClick={handleOpenGetProductPicker}>
                      {getProducts.length > 0 ? "Change Reward Product" : "Browse Reward Product"}
                    </s-button>
                  </s-stack>

                  {getProducts.length > 0 && (
                    <s-box padding="small-300">
                      <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                        <s-stack direction="inline" gap="base" alignItems="center">
                          <img
                            src={getProducts[0].image || "https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-lifestyle-2_large.png"}
                            alt={getProducts[0].title}
                            style={{ width: "42px", height: "42px", objectFit: "cover", borderRadius: "4px" }}
                          />
                          <s-stack gap="extra-tight">
                            <s-text weight="semibold">{getProducts[0].title}</s-text>
                            {getProducts[0].price && (
                              <s-text tone="subdued" size="small">
                                {formatMoney(getProducts[0].price, shopCurrency)}
                              </s-text>
                            )}
                          </s-stack>
                        </s-stack>

                        <s-button
                          type="button"
                          variant="primary"
                          tone="critical"
                          icon="delete"
                          accessibilityLabel="Remove reward product"
                          onClick={handleRemoveGetProduct}
                        />
                      </s-stack>
                    </s-box>
                  )}
                </>
              )}
            </s-stack>
          </s-section>

          {/* Section: 4. Discount Settings */}
          <s-section heading="4. Discount Settings">
            <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
              <div>
                <s-select
                  label="Discount type"
                  value={discountType}
                  disabled={dealType === "BOGO" ? "true" : undefined}
                  onChange={(e) => setDiscountType(e.target.value)}
                >
                  <s-option value="PERCENTAGE">Percentage</s-option>
                  <s-option value="FIXED_AMOUNT">Fixed amount</s-option>
                </s-select>
              </div>
              <div>
                <s-number-field
                  label="Value *"
                  value={String(discountValue)}
                  disabled={dealType === "BOGO" ? "true" : undefined}
                  suffix={discountType === "PERCENTAGE" ? "%" : (currencySymbol || "Fixed")}
                  onInput={(e) => setDiscountValue(Math.max(0, parseFloat(e.target.value || "0")))}
                />
              </div>
            </s-grid>
          </s-section>

          {/* Section: 5. Active Dates */}
          <OfferScheduleSection
            heading="5. Active Dates"
            shopTimezone={shopTimezone || "UTC"}
            timezoneAbbr={timezoneAbbr}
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
            timeOptions={timeOptions}
          />

          {/* Section: Combinations */}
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
        <s-badge
          slot="supplemental"
          tone={
            !isEdit || offer?.computedStatus === "ACTIVE"
              ? "success"
              : offer?.computedStatus === "SCHEDULED"
                ? "info"
                : "attention"
          }
        >
          {!isEdit || offer?.computedStatus === "ACTIVE"
            ? "Active"
            : offer?.computedStatus === "SCHEDULED"
              ? "Scheduled"
              : "Deactivated"}
        </s-badge>
        <s-stack gap="base">
          <s-stack gap="tight">
            <s-text weight="bold">Offer title</s-text>
            <s-paragraph tone={title.trim() ? "default" : "subdued"}>
              {title.trim() || "No title set"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Promotion type</s-text>
            <s-paragraph tone="subdued">
              • {dealType === "BOGO" ? "Buy 1 Get 1 Free" : dealType === "BUY_X_GET_X" ? `Buy ${buyQty} Get ${getQty} (Same Product)` : `Buy ${buyQty} Get ${getQty} (Different Product)`}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Reward discount</s-text>
            <s-paragraph tone="subdued">
              • {dealType === "BOGO" ? "100% Free" : discountType === "PERCENTAGE" ? `${discountValue}% off` : `${currencySymbol}${discountValue} off per item`}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Customer Buy Product(s)</s-text>
            {buyProducts.length > 0 ? (
              buyProducts.map((p) => (
                <s-paragraph key={p.id} tone="subdued">
                  • {p.title}
                </s-paragraph>
              ))
            ) : (
              <s-paragraph tone="subdued">• No products selected</s-paragraph>
            )}
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Customer Get Product</s-text>
            <s-paragraph tone="subdued">
              {dealType === "BUY_X_GET_Y" || (dealType === "BOGO" && !bogoSameItem) ? (getProducts[0]?.title ? `• ${getProducts[0].title}` : "• No reward product selected") : "• Matches purchased product"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Active dates</s-text>
            <s-paragraph tone="subdued">
              • Starts {startsAtDate} at {formatTime12h(startsAtTime)} ({timezoneAbbr})
              {hasEndDate && endsAtDate ? ` • Ends ${endsAtDate} at ${formatTime12h(endsAtTime)} (${timezoneAbbr})` : ""}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Combinations</s-text>
            <s-paragraph tone="subdued">
              • Managed store-wide in <s-link href="/app/settings">Settings</s-link>
            </s-paragraph>
          </s-stack>
        </s-stack>
      </s-section>

      {/* Right side Sidebar: Live Widget Preview in slot="aside" */}
      <BogoWidgetPreview
        dealType={dealType}
        buyQty={buyQty}
        getQty={getQty}
        buyProducts={buyProducts}
        getProducts={getProducts}
        discountType={discountType}
        discountValue={discountValue}
        sameItem={dealType === "BUY_X_GET_Y" ? false : dealType === "BUY_X_GET_X" ? true : bogoSameItem}
        widgetTitle={widgetTitle}
        shopDomain={shop}
        shopCurrency={shopCurrency}
        widgetSettings={widgetSettings}
        asSection={true}
      />
    </s-page>
  );
}
