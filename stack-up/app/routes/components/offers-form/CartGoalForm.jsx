/* eslint-disable react/prop-types */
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
  getTimezoneAbbr,
  generateTimeOptions,
} from "../../../utils/timezone";
import CartGoalWidgetPreview from "../Preview/CartGoalWidgetPreview";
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

export default function CartGoalForm({
  mode = "create",
  shopTimezone,
  timezoneAbbr,
  currentTime,
  shop,
  shopCurrency = "",
  isFunctionDeployed,
  offer = null,
  configuration: configurationProp = null,
  widgetSettings = null,
  themeBlockStatus = null,
  nextOfferNumber = 1,
  hasExistingActiveOffer = false,
  existingActiveOffer = null,
}) {
  const isEdit = mode === "edit";
  const configuration = useMemo(() => configurationProp || {}, [configurationProp]);
  const actionData = useActionData();
  const navigation = useNavigation();
  const submit = useSubmit();
  const [searchParams, setSearchParams] = useSearchParams();
  const shopify = useAppBridge();

  const currencySymbol = useMemo(() => getCurrencySymbol(shopCurrency), [shopCurrency]);

  const [isSaving, setIsSaving] = useState(false);
  const isRedirecting = isEdit
    ? navigation.state === "loading" && !navigation.location?.pathname.includes("/edit/")
    : navigation.state === "loading" && navigation.location?.pathname !== "/app/offers/cart-goal/create";
  const isSubmitting = (isSaving || navigation.state === "submitting" || (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post")) && !isRedirecting;

  const submittingIntent = navigation.formData?.get("intent");
  const isDeactivating = isEdit && isSubmitting && submittingIntent === "deactivate";
  const isDeleting = isEdit && isSubmitting && submittingIntent === "delete";
  const isActivating = isEdit && isSubmitting && submittingIntent === "activate";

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

  // Form State
  const defaultTitle = `Spend More, Save More #${nextOfferNumber}`;
  const [title, setTitle] = useState(isEdit ? (offer?.title || "Cart Goal") : defaultTitle);
  const [widgetTitle, setWidgetTitle] = useState(isEdit ? (configuration.widgetTitle || "") : "");
  const [status, setStatus] = useState(isEdit ? (offer?.status || "ACTIVE") : "ACTIVE");
  const [applyTo, setApplyTo] = useState(isEdit ? (configuration.applyTo || "ALL") : "ALL");
  const [selectedCollections, setSelectedCollections] = useState(isEdit && Array.isArray(configuration.collections) ? configuration.collections : []);
  const [selectedProducts, setSelectedProducts] = useState(isEdit && Array.isArray(configuration.products) ? configuration.products : []);

  // Progressive Tiers Builder State
  const [activeTierTab, setActiveTierTab] = useState(0);
  const initialTiers = useMemo(() => {
    return Array.isArray(configuration.tiers) && configuration.tiers.length > 0
      ? configuration.tiers.map((t) => ({
        minAmount: t.minAmount,
        discountType: t.discountType || "PERCENTAGE",
        discountValue: t.discountValue || 0,
        hasDiscount: t.hasDiscount !== undefined ? Boolean(t.hasDiscount) : (parseFloat(t.discountValue) > 0),
        hasFreeShipping: Boolean(t.hasFreeShipping),
        freeGift: t.freeGift || null,
        maxCap: t.maxCap || "",
        label: t.label || "",
        showFreeGift: Boolean(t.showFreeGift || (t.freeGift && (t.freeGift.variantId || t.freeGift.id))),
        showFreeShipping: Boolean(t.showFreeShipping || t.hasFreeShipping),
        showMaxCap: Boolean(t.showMaxCap || t.maxCap),
      }))
      : [
        {
          minAmount: 100,
          discountType: "PERCENTAGE",
          discountValue: 10,
          hasDiscount: true,
          hasFreeShipping: false,
          freeGift: null,
          maxCap: "",
          label: "10% off",
          showFreeGift: false,
          showFreeShipping: false,
          showMaxCap: false,
        },
      ];
  }, [configuration.tiers]);
  const [tiers, setTiers] = useState(isEdit ? initialTiers : [
    {
      minAmount: 100,
      discountType: "PERCENTAGE",
      discountValue: 10,
      hasDiscount: true,
      hasFreeShipping: false,
      freeGift: null,
      maxCap: "",
      label: "10% off",
      showFreeGift: false,
      showFreeShipping: false,
      showMaxCap: false,
    },
  ]);

  // Dates in shop's timezone
  const todayStr = getShopTodayDate(shopTimezone);
  const [startsAtDate, setStartsAtDate] = useState(isEdit ? (offer?.startsAtDate || todayStr) : todayStr);
  const [startsAtTime, setStartsAtTime] = useState(isEdit ? (offer?.startsAtTime || "00:00:00") : (typeof currentTime === "string" ? currentTime : "00:00:00"));
  const [hasEndDate, setHasEndDate] = useState(isEdit ? Boolean(offer?.hasEndDate) : false);
  const [endsAtDate, setEndsAtDate] = useState(isEdit ? (offer?.endsAtDate || "") : "");
  const [endsAtTime, setEndsAtTime] = useState(isEdit ? (offer?.endsAtTime || "23:59:59") : "23:59:59");
  const tzAbbr = timezoneAbbr || getTimezoneAbbr(shopTimezone);

  // Sync form state when loader data changes (after save/activate/deactivate)
  useEffect(() => {
    if (!isEdit || !offer) return;
    setTitle(offer.title || "");
    setWidgetTitle(configuration.widgetTitle || "");
    setStatus(offer.status || "ACTIVE");
    setApplyTo(configuration.applyTo || "ALL");
    setSelectedCollections(Array.isArray(configuration.collections) ? configuration.collections : []);
    setSelectedProducts(Array.isArray(configuration.products) ? configuration.products : []);
    setTiers(initialTiers);
    setStartsAtDate(offer.startsAtDate || todayStr);
    setStartsAtTime(offer.startsAtTime || "00:00:00");
    setHasEndDate(Boolean(offer.hasEndDate));
    setEndsAtDate(offer.endsAtDate || "");
    setEndsAtTime(offer.endsAtTime || "23:59:59");
    setIsSaving(false);
    shopify.saveBar?.hide(isEdit ? "edit-cart-goal-save-bar" : "create-cart-goal-save-bar");
  }, [isEdit, offer, configuration, initialTiers, todayStr, shopify]);

  const startTimeOptions = useMemo(() => generateTimeOptions(false, startsAtTime), [startsAtTime]);
  const endTimeOptions = useMemo(() => generateTimeOptions(true, endsAtTime), [endsAtTime]);

  const lastHandledActionRef = useRef(null);

  // Toast notifications & modal cleanup based on query params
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
    if (actionSuccess === "saved" || searchParams.get("saved") === "true") {
      shopify.toast.show("Cart Goal offer updated successfully!");
      shopify.saveBar?.hide(isEdit ? "edit-cart-goal-save-bar" : "create-cart-goal-save-bar");
      if (searchParams.has("saved")) {
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete("saved");
          return next;
        }, { replace: true });
      }
    }
  }, [isEdit, actionData, searchParams, setSearchParams, shopify, offer]);

  // Active Tier helper
  const currentTier = tiers[activeTierTab] || tiers[0];

  const computeTierLabel = (tier, idx) => {
    const parts = [];
    const val = parseFloat(tier.discountValue) || 0;
    if (tier.hasDiscount && val > 0) {
      parts.push(tier.discountType === "FIXED_AMOUNT" ? `${currencySymbol}${val} off` : `${val}% off`);
    }
    if (tier.hasFreeShipping) {
      parts.push("Free Shipping");
    }
    if (tier.freeGift && (tier.freeGift.title || tier.freeGift.variantId)) {
      parts.push(`Free ${tier.freeGift.title || "Gift"}`);
    }
    return parts.length > 0 ? parts.join(" + ") : `Tier ${idx + 1}`;
  };

  const updateCurrentTier = (field, value) => {
    setTiers((prev) => {
      const next = [...prev];
      if (next[activeTierTab]) {
        const updated = { ...next[activeTierTab], [field]: value };
        updated.label = computeTierLabel(updated, activeTierTab);
        next[activeTierTab] = updated;
      }
      return next;
    });
  };

  const handleAddTier = () => {
    const lastTier = tiers[tiers.length - 1];
    const nextMin = lastTier ? (Number(lastTier.minAmount) || 0) + 100 : 100;

    const newTier = {
      minAmount: nextMin,
      discountType: "PERCENTAGE",
      discountValue: 0,
      hasDiscount: false,
      hasFreeShipping: false,
      freeGift: null,
      maxCap: "",
      label: `Tier ${tiers.length + 1}`,
      showFreeGift: false,
      showMaxCap: false,
    };

    setTiers((prev) => [...prev, newTier]);
    setActiveTierTab(tiers.length);
  };

  const handleRemoveTier = (indexToRemove) => {
    if (tiers.length <= 1) return;
    setTiers((prev) => prev.filter((_, idx) => idx !== indexToRemove));
    setActiveTierTab((prev) => (prev >= indexToRemove && prev > 0 ? prev - 1 : prev));
  };

  const handleOpenGiftPicker = async () => {
    try {
      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: false,
        action: "select",
        filter: { archived: false, draft: false, query: "status:active" },
      });

      if (selected && Array.isArray(selected) && selected.length > 0) {
        const product = selected[0];
        const variant = product.variants?.[0] || {};
        const image = product.images?.[0]?.originalSrc || product.featuredImage?.url || "";

        updateCurrentTier("freeGift", {
          productId: product.id,
          variantId: variant.id,
          title: product.title,
          variantTitle: variant.title || "Default Variant",
          price: parseFloat(variant.price || 0) || 0,
          image,
        });
      }
    } catch (err) {
      console.warn("[CartGoalEdit] Error in gift picker:", err);
    }
  };

  const handleOpenCollectionPicker = async () => {
    try {
      const selection = selectedCollections.map((c) => ({ id: c.id }));
      const selected = await shopify.resourcePicker({
        type: "collection",
        multiple: true,
        action: "select",
        selectionIds: selection,
        initialSelectionIds: selection,
      });
      if (selected && Array.isArray(selected)) {
        setSelectedCollections(selected.map((c) => ({
          id: c.id,
          title: c.title,
          handle: c.handle,
          image: c.image?.originalSrc || c.image?.url || "",
        })));
      }
    } catch (err) {
      console.warn("[CartGoalEdit] Error in collection picker:", err);
    }
  };

  const handleOpenProductPicker = async () => {
    try {
      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        action: "select",
        filter: { archived: false, draft: false, query: "status:active" },
      });
      if (selected && Array.isArray(selected)) {
        setSelectedProducts(selected.map((p) => ({
          id: p.id,
          title: p.title,
          handle: p.handle || "",
          image: p.images?.[0]?.originalSrc || p.featuredImage?.url || "",
          variants: Array.isArray(p.variants) ? p.variants.map((v) => ({
            id: v.id,
            title: v.title,
            price: parseFloat(v.price) || 0,
          })) : [],
        })));
      }
    } catch (err) {
      console.warn("[CartGoalEdit] Error in product picker:", err);
    }
  };

  // Dirty state calculation
  const isDirty = isEdit
    ? Boolean(
      title.trim() !== (offer?.title || "").trim() ||
      widgetTitle.trim() !== (configuration.widgetTitle || "").trim() ||
      status !== (offer?.status || "ACTIVE") ||
      applyTo !== (configuration.applyTo || "ALL") ||
      JSON.stringify(selectedCollections.map((c) => c.id || c)) !== JSON.stringify((configuration.collections || []).map((c) => c.id || c)) ||
      JSON.stringify(selectedProducts.map((p) => p.id || p)) !== JSON.stringify((configuration.products || []).map((p) => p.id || p)) ||
      JSON.stringify(tiers) !== JSON.stringify(initialTiers) ||
      startsAtDate !== (offer?.startsAtDate || todayStr) ||
      startsAtTime !== (offer?.startsAtTime || "00:00:00") ||
      hasEndDate !== Boolean(offer?.hasEndDate) ||
      (hasEndDate && endsAtDate !== (offer?.endsAtDate || "")) ||
      (hasEndDate && endsAtTime !== (offer?.endsAtTime || "23:59:59"))
    )
    : Boolean(
      title.trim() !== defaultTitle ||
      widgetTitle.trim() !== "" ||
      status !== "ACTIVE" ||
      applyTo !== "ALL" ||
      selectedCollections.length > 0 ||
      selectedProducts.length > 0 ||
      tiers.length > 1 ||
      tiers[0]?.minAmount !== 100 ||
      tiers[0]?.discountValue !== 10 ||
      tiers[0]?.hasFreeShipping ||
      tiers[0]?.freeGift !== null ||
      tiers[0]?.showMaxCap ||
      startsAtDate !== todayStr ||
      hasEndDate ||
      endsAtDate !== ""
    );

  useEffect(() => {
    if (isRedirecting) {
      setIsSaving(false);
      shopify.saveBar?.hide(isEdit ? "edit-cart-goal-save-bar" : "create-cart-goal-save-bar");
    }
  }, [isEdit, isRedirecting, shopify]);

  useEffect(() => {
    if (navigation.state === "idle") {
      setIsSaving(false);
    }
  }, [navigation.state]);

  useEffect(() => {
    return () => {
      shopify.saveBar?.hide(isEdit ? "edit-cart-goal-save-bar" : "create-cart-goal-save-bar");
    };
  }, [isEdit, shopify]);

  const handleDiscard = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (isEdit) {
      setTitle(offer?.title || "");
      setWidgetTitle(configuration.widgetTitle || "");
      setStatus(offer?.status || "ACTIVE");
      setApplyTo(configuration.applyTo || "ALL");
      setSelectedCollections(Array.isArray(configuration.collections) ? configuration.collections : []);
      setSelectedProducts(Array.isArray(configuration.products) ? configuration.products : []);
      setTiers(initialTiers);
      setStartsAtDate(offer?.startsAtDate || todayStr);
      setStartsAtTime(offer?.startsAtTime || "00:00:00");
      setHasEndDate(Boolean(offer?.hasEndDate));
      setEndsAtDate(offer?.endsAtDate || "");
      setEndsAtTime(offer?.endsAtTime || "23:59:59");
      shopify.saveBar?.hide("edit-cart-goal-save-bar");
    } else {
      setTitle(defaultTitle);
      setWidgetTitle("");
      setStatus("ACTIVE");
      setApplyTo("ALL");
      setSelectedCollections([]);
      setSelectedProducts([]);
      setTiers([{ minAmount: 100, discountType: "PERCENTAGE", discountValue: 10, hasDiscount: true, hasFreeShipping: false, freeGift: null, maxCap: "", label: "10% off", showFreeGift: false, showFreeShipping: false, showMaxCap: false }]);
      setStartsAtDate(todayStr);
      setStartsAtTime(typeof currentTime === "string" ? currentTime : "00:00:00");
      setHasEndDate(false);
      setEndsAtDate("");
      setEndsAtTime("23:59:59");
      shopify.saveBar?.hide("create-cart-goal-save-bar");
    }
    setActiveTierTab(0);
    setIsSaving(false);
  };

  useEffect(() => {
    if (actionData?.error) {
      setIsSaving(false);
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  const handleSubmit = () => {
    if (!isEdit && hasExistingActiveOffer) {
      shopify.toast.show(`A Cart Goal already exists ("${existingActiveOffer?.title || "Active Campaign"}"). Only 1 Cart Goal campaign can run at a time.`, { isError: true });
      return;
    }
    if (!title.trim()) {
      shopify.toast.show("Please enter an offer title", { isError: true });
      return;
    }
    for (let i = 0; i < tiers.length; i++) {
      const min = parseFloat(tiers[i].minAmount);
      if (isNaN(min) || min <= 0) {
        shopify.toast.show(`Tier ${i + 1} must have a valid minimum cart value greater than 0`, { isError: true });
        return;
      }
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
    if (isEdit) formData.append("intent", "update");
    formData.append("title", title);
    formData.append("widgetTitle", widgetTitle);
    formData.append("status", status);
    formData.append("applyTo", applyTo);
    formData.append("collections", JSON.stringify(selectedCollections));
    formData.append("products", JSON.stringify(selectedProducts));
    formData.append("tiers", JSON.stringify(tiers));

    formData.append("startsAtDate", startsAtDate);
    formData.append("startsAtTime", startsAtTime);
    formData.append("hasEndDate", String(hasEndDate));
    if (hasEndDate && endsAtDate) {
      formData.append("endsAtDate", endsAtDate);
      formData.append("endsAtTime", endsAtTime);
    }

    submit(formData, { method: "post" });
  };

  return (
    <s-page heading={isEdit ? (title || "Edit Cart Goal Offer") : "Create Cart Goal Offer"}>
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

      <SaveBar id={isEdit ? "edit-cart-goal-save-bar" : "create-cart-goal-save-bar"} open={isDirty}>
        <button
          type="button"
          variant="primary"
          onClick={handleSubmit}
          loading={isSubmitting ? "true" : undefined}
          disabled={isEdit ? (!isDirty ? "true" : undefined) : ((isSubmitting || hasExistingActiveOffer) ? "true" : undefined)}
        >
          {isEdit ? "Save" : (hasExistingActiveOffer ? "Campaign Already Exists" : "Save")}
        </button>
        <button
          type="button"
          onClick={handleDiscard}
          disabled={isSubmitting ? "true" : undefined}
        >
          Discard
        </button>
      </SaveBar>

      <form onSubmit={(e) => { e.preventDefault(); handleSubmit(); }}>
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
            <s-banner tone="critical" heading="Cannot save campaign" dismissible>
              <s-paragraph>{actionData.error}</s-paragraph>
            </s-banner>
          )}

          {!isEdit && hasExistingActiveOffer && (
            <s-banner tone="critical" heading="Cannot Create: Cart Goal Already Exists">
              <s-paragraph>
                You already have an active Cart Goal campaign (<strong>{existingActiveOffer?.title || "Active Campaign"}</strong>).
                To maintain a clean cart experience, only one Cart Goal campaign can be active at a time.
              </s-paragraph>
              <s-stack direction="inline" gap="small" paddingBlockStart="small">
                {existingActiveOffer?.id && (
                  <s-button variant="primary" href={`/app/offers/cart-goal/edit/${existingActiveOffer.id}`}>
                    Edit Existing Campaign
                  </s-button>
                )}
                <s-button variant="secondary" href="/app/offers">View All Discounts</s-button>
              </s-stack>
            </s-banner>
          )}

          {!isFunctionDeployed && (
            <s-banner tone="warning" heading="Deploy Function to Enable Checkout Discounts" dismissible>
              <s-paragraph>
                The storefront progress bar is active. To enable automatic checkout discounts (10% off, free shipping, etc.) in Shopify Checkout, deploy the extension to your store by running:
              </s-paragraph>
              <s-paragraph>
                <code>shopify app deploy</code>
              </s-paragraph>
            </s-banner>
          )}

          {/* Section: Offer Details */}
          <s-section heading="Offer details">
            <s-grid gridTemplateColumns="1fr" gap="base">
              <s-text-field
                label="Discount title (Internal & Checkout)"
                name="title"
                placeholder="e.g. Spend More, Save More (Tiered Savings)"
                value={title}
                onInput={(e) => setTitle(e.target.value)}
                details="Shown at checkout and in Shopify Admin when this discount applies."
                required
              ></s-text-field>

              <s-text-field
                label="Widget title (Displayed on Cart Drawer & Cart Page)"
                name="widgetTitle"
                placeholder="e.g. Spend More, Save More (leave blank for default)"
                value={widgetTitle}
                onInput={(e) => setWidgetTitle(e.target.value)}
                details="Custom heading shown above the progress bar on the storefront for this offer."
              ></s-text-field>
            </s-grid>
          </s-section>

          {/* Section: 1. Select Eligible Products */}
          <s-section heading="1. Select Eligible Products & Exclusions">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Choose whether all items in the cart contribute toward unlocking the goal, or only items from specific collections or products.
              </s-paragraph>

              <s-select
                label="Applies to"
                value={applyTo}
                onChange={(e) => setApplyTo(e.target.value)}
              >
                <s-option value="ALL">All products</s-option>
                <s-option value="COLLECTIONS">Specific collections</s-option>
                <s-option value="PRODUCTS">Specific products</s-option>
              </s-select>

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
                    <s-text weight="bold">
                      {selectedCollections.length} Collection(s) selected
                    </s-text>
                    <s-button type="button" variant="primary" onClick={handleOpenCollectionPicker}>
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
                                onClick={() => setSelectedCollections((prev) => prev.filter((item) => item.id !== c.id))}
                              />
                            </s-stack>
                          </s-box>
                        </div>
                      ))}
                    </s-box>
                  ) : (
                    <s-paragraph tone="subdued">
                      No collections selected yet. Click &quot;Browse Collections&quot; to pick.
                    </s-paragraph>
                  )}
                </s-stack>
              )}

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
                    <s-text weight="bold">
                      {selectedProducts.length} Product(s) selected
                    </s-text>
                    <s-button type="button" variant="primary" onClick={handleOpenProductPicker}>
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
                                {p.image ? (
                                  <s-thumbnail src={p.image} alt={p.title} size="small" />
                                ) : (
                                  <s-thumbnail alt={p.title} size="small" />
                                )}
                                <s-text weight="semibold">{p.title}</s-text>
                              </s-stack>
                              <s-button
                                type="button"
                                variant="primary"
                                tone="critical"
                                icon="delete"
                                accessibilityLabel={`Remove ${p.title}`}
                                onClick={() => setSelectedProducts((prev) => prev.filter((item) => item.id !== p.id))}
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
            </s-stack>
          </s-section>

          {/* Section: 2. Tiers & Rewards */}
          <s-section heading="2. Cart Goal Tiers & Rewards">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Configure progressive cart value milestones. Customers unlock higher discounts, free shipping, or free gifts as their cart value grows.
              </s-paragraph>

              {/* Horizontal Tier Tabs + Add Tier Button */}
              <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                <s-stack direction="inline" gap="small-200" alignItems="center">
                  {tiers.map((t, idx) => (
                    <s-button
                      key={idx}
                      type="button"
                      variant={activeTierTab === idx ? "primary" : "secondary"}
                      onClick={() => setActiveTierTab(idx)}
                    >
                      Tier {idx + 1}
                    </s-button>
                  ))}
                </s-stack>

                <s-button
                  type="button"
                  variant="tertiary"
                  onClick={handleAddTier}
                >
                  + Add tier
                </s-button>
              </s-stack>

              <s-divider />

              {/* Active Tier Details */}
              {currentTier && (
                <s-stack gap="base">
                  <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                    <s-text weight="bold">Tier {activeTierTab + 1} Details</s-text>
                    {tiers.length > 1 && (
                      <s-button
                        type="button"
                        variant="primary"
                        tone="critical"
                        icon="delete"
                        accessibilityLabel={`Delete Tier ${activeTierTab + 1}`}
                        onClick={() => handleRemoveTier(activeTierTab)}
                      />
                    )}
                  </s-stack>

                  <div style={{ maxWidth: "260px" }}>
                    <s-number-field
                      label={`Minimum cart value (${shopCurrency || "Base currency"})`}
                      prefix={currencySymbol}
                      min="1"
                      step="any"
                      value={String(currentTier.minAmount)}
                      onInput={(e) => updateCurrentTier("minAmount", e.target.value)}
                      required
                    ></s-number-field>
                  </div>

                  {/* Rewards Selection for this Milestone */}
                  <s-stack gap="small">
                    <s-text tone="subdued" size="small" weight="bold">Select rewards unlocked at this milestone:</s-text>
                    <s-stack direction="inline" gap="small">
                      <s-button
                        type="button"
                        variant={currentTier.hasDiscount ? "primary" : "secondary"}
                        onClick={() => {
                          const nextState = !currentTier.hasDiscount;
                          updateCurrentTier("hasDiscount", nextState);
                          if (!nextState) {
                            updateCurrentTier("discountValue", 0);
                          } else if (!currentTier.discountValue || Number(currentTier.discountValue) === 0) {
                            updateCurrentTier("discountValue", 10);
                          }
                        }}
                      >
                        {currentTier.hasDiscount ? `✓ Discount (% or ${currencySymbol})` : `+ Discount (% or ${currencySymbol})`}
                      </s-button>

                      <s-button
                        type="button"
                        variant={currentTier.hasFreeShipping ? "primary" : "secondary"}
                        onClick={() => {
                          const nextVal = !currentTier.hasFreeShipping;
                          updateCurrentTier("hasFreeShipping", nextVal);
                        }}
                      >
                        {currentTier.hasFreeShipping ? "✓ Free shipping" : "+ Free shipping"}
                      </s-button>

                      <s-button
                        type="button"
                        variant={currentTier.showFreeGift || currentTier.freeGift ? "primary" : "secondary"}
                        onClick={() => {
                          const nextState = !(currentTier.showFreeGift || currentTier.freeGift);
                          updateCurrentTier("showFreeGift", nextState);
                          if (!nextState) updateCurrentTier("freeGift", null);
                        }}
                      >
                        {currentTier.freeGift ? "✓ Free gift" : "+ Free gift"}
                      </s-button>

                      {currentTier.hasDiscount && currentTier.discountType === "PERCENTAGE" && (
                        <s-button
                          type="button"
                          variant={currentTier.showMaxCap || currentTier.maxCap ? "primary" : "secondary"}
                          onClick={() => {
                            const nextState = !(currentTier.showMaxCap || currentTier.maxCap);
                            updateCurrentTier("showMaxCap", nextState);
                            if (!nextState) updateCurrentTier("maxCap", "");
                          }}
                        >
                          {currentTier.maxCap ? "✓ Max discount cap" : "+ Max discount cap"}
                        </s-button>
                      )}
                    </s-stack>
                  </s-stack>

                  {/* Discount Inputs (Only shown if Discount is selected for this tier) */}
                  {currentTier.hasDiscount && (
                    <s-grid gridTemplateColumns="repeat(2, 1fr)" gap="small" style={{ maxWidth: "520px" }}>
                      <s-grid-item gridColumn="span 1">
                        <s-select
                          label="Discount type"
                          value={currentTier.discountType || "PERCENTAGE"}
                          onChange={(e) => updateCurrentTier("discountType", e.target.value)}
                        >
                          <s-option value="PERCENTAGE">Percentage (%)</s-option>
                          <s-option value="FIXED_AMOUNT">{`Fixed amount (${currencySymbol})`}</s-option>
                        </s-select>
                      </s-grid-item>

                      <s-grid-item gridColumn="span 1">
                        <s-number-field
                          label="Discount value"
                          min="1"
                          step="any"
                          suffix={currentTier.discountType === "FIXED_AMOUNT" ? currencySymbol : "%"}
                          value={String(currentTier.discountValue || "")}
                          onInput={(e) => updateCurrentTier("discountValue", e.target.value)}
                          required
                        ></s-number-field>
                      </s-grid-item>
                    </s-grid>
                  )}

                  {/* Free Gift Selector Box */}
                  {(currentTier.showFreeGift || currentTier.freeGift) && (
                    <s-box background="subdued" padding="base" borderRadius="base">
                      <s-stack gap="small">
                        <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                          <s-text weight="bold">Free gift product</s-text>
                          <s-button type="button" variant="primary" onClick={handleOpenGiftPicker}>
                            {currentTier.freeGift ? "Change product" : "Browse products"}
                          </s-button>
                        </s-stack>

                        {currentTier.freeGift ? (
                          <s-box padding="small" background="base" borderRadius="base">
                            <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                              <s-stack direction="inline" gap="base" alignItems="center">
                                {currentTier.freeGift.image ? (
                                  <s-thumbnail src={currentTier.freeGift.image} alt={currentTier.freeGift.title} size="small" />
                                ) : (
                                  <s-thumbnail alt={currentTier.freeGift.title} size="small" />
                                )}
                                <s-stack gap="extra-tight">
                                  <s-text weight="semibold">{currentTier.freeGift.title}</s-text>
                                  <s-text tone="subdued" size="small">
                                    {currentTier.freeGift.variantTitle || "Default"} • Free (100% off) at checkout
                                  </s-text>
                                </s-stack>
                              </s-stack>

                              <s-button
                                type="button"
                                variant="primary"
                                tone="critical"
                                icon="delete"
                                accessibilityLabel="Remove free gift"
                                onClick={() => updateCurrentTier("freeGift", null)}
                              />
                            </s-stack>
                          </s-box>
                        ) : (
                          <s-paragraph tone="subdued">
                            No gift selected yet. Click &quot;Browse products&quot; to pick the item shoppers receive for free upon reaching this threshold.
                          </s-paragraph>
                        )}
                      </s-stack>
                    </s-box>
                  )}

                  {/* Max Discount Cap Input */}
                  {(currentTier.showMaxCap || currentTier.maxCap) && (
                    <div style={{ maxWidth: "240px" }}>
                      <s-number-field
                        label="Maximum discount amount cap"
                        prefix={currencySymbol}
                        min="1"
                        step="any"
                        placeholder="e.g. 50"
                        value={String(currentTier.maxCap || "")}
                        onInput={(e) => updateCurrentTier("maxCap", e.target.value)}
                      ></s-number-field>
                    </div>
                  )}
                </s-stack>
              )}
            </s-stack>
          </s-section>

          {/* Section: Active Dates */}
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
                  Discount combinations (Product, Order, and Shipping) apply globally across all offers. You can configure them anytime in{" "}
                  <s-link href="/app/settings">Settings → Combinations</s-link>.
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
            <s-text weight="bold">Tiers & Milestones</s-text>
            {tiers.map((t, idx) => {
              const parts = [];
              const val = parseFloat(t.discountValue) || 0;
              if (t.hasDiscount && val > 0) parts.push(t.discountType === "FIXED_AMOUNT" ? `${currencySymbol}${val} off` : `${val}% off`);
              if (t.hasFreeShipping) parts.push("Free Shipping");
              if (t.freeGift) parts.push(`Free ${t.freeGift.title || "Gift"}`);
              if (t.maxCap) parts.push(`(Capped at ${currencySymbol}${t.maxCap})`);
              const rewardSummary = parts.length > 0 ? parts.join(" + ") : "No reward selected";
              return (
                <s-paragraph key={idx} tone="subdued">
                  • Tier {idx + 1}: Spend {currencySymbol}{t.minAmount}+ → {rewardSummary}
                </s-paragraph>
              );
            })}
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Active dates</s-text>
            <s-paragraph tone="subdued">
              • Starts {startsAtDate || todayStr} at {formatTime12h(startsAtTime)} ({tzAbbr})
              {hasEndDate && endsAtDate ? ` • Ends ${endsAtDate} at ${formatTime12h(endsAtTime)} (${tzAbbr})` : ""}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Combinations</s-text>
            <s-paragraph tone="subdued">
              • Managed store-wide in <s-link href="/app/settings">Settings</s-link>
            </s-paragraph>
          </s-stack>

          <s-stack background="subdued" padding="small" borderRadius="base" gap="small">
            <s-text size="small" weight="bold">How it applies:</s-text>
            <s-paragraph size="small" tone="subdued">
              When a customer adds items to cart reaching any threshold, the discount is applied automatically at checkout and in the cart drawer.
            </s-paragraph>
          </s-stack>
        </s-stack>
      </s-section>

      {/* Right side Sidebar: Live Widget Preview in slot="aside" */}
      <CartGoalWidgetPreview
        title={title}
        widgetTitle={widgetTitle}
        tiers={tiers}
        applyTo={applyTo}
        collections={selectedCollections}
        products={selectedProducts}
        shopDomain={shop}
        currency={shopCurrency}
        widgetSettings={widgetSettings}
        asSection={true}
      />
    </s-page>
  );
}
