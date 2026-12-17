/* eslint-disable react/prop-types */
import { useState, useEffect, useMemo, useRef } from "react";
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
import VolumeWidgetPreview from "../Preview/VolumeWidgetPreview";
import { formatMoney } from "../../../utils/currency";
import ThemeBlockStatusBanner from "../ThemeBlockStatusBanner";
import OfferScheduleSection from "../time-schedule/OfferScheduleSection";

const DEFAULT_TIERS = [
  { quantity: 1, discountType: "none", value: 0, title: "Buy {quantity}", label: "Standard", badge: "", isDefault: true, mq: 1, d: 0, t: "N", b: "", s: "Standard" },
  { quantity: 2, discountType: "percent", value: 10, title: "Buy {quantity}", label: "Save 10%", badge: "Most popular", isDefault: false, mq: 2, d: 10, t: "P", b: "Most popular", s: "Save 10%" },
  { quantity: 3, discountType: "percent", value: 20, title: "Buy 3+", label: "Save 20%", badge: "", isDefault: false, mq: 3, d: 20, t: "P", b: "", s: "Save 20%" },
];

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

function normalizeTier(t, idx, hasExplicitDefault = false) {
  const qty = parseInt(t.mq ?? t.quantity ?? idx + 1, 10) || 1;
  const val = parseFloat(t.d ?? t.value ?? t.discount ?? 0) || 0;
  let type = "percent";
  if (t.t === "N" || t.discountType === "none" || (val === 0 && !t.t && !t.discountType)) type = "none";
  else if (t.t === "F" || t.discountType === "fixed" || t.discountType === "FIXED_AMOUNT") type = "fixed";
  else if (t.t === "P" || t.discountType === "percent" || t.discountType === "PERCENTAGE") type = "percent";

  const isDefault = hasExplicitDefault
    ? Boolean(t.df === true || t.df === "true" || t.isDefault === true || t.isDefault === "true")
    : Boolean(t.df === true || t.df === "true" || t.isDefault === true || t.isDefault === "true" || idx === 0);

  return {
    quantity: qty,
    discountType: type,
    value: val,
    title: t.title || "Buy {quantity}",
    label: t.s ?? t.label ?? t.subtitle ?? "",
    badge: t.b ?? t.badge ?? "",
    isDefault,
    mq: qty,
    d: val,
    t: type === "fixed" ? "F" : type === "none" ? "N" : "P",
    b: t.b ?? t.badge ?? "",
    s: t.s ?? t.label ?? t.subtitle ?? "",
    df: isDefault ? true : undefined,
  };
}

/**
 * Shared Create & Edit form for Volume Discount (Quantity Breaks) offers.
 */
export default function VolumeDiscountForm({
  mode = "create",
  offer = null,
  shop,
  shopCurrency,
  shopTimezone,
  timezoneAbbr,
  currentTime,
  usedMainProducts = [],
  widgetSettings = null,
  themeBlockStatus = null,
}) {
  const isEdit = mode === "edit";
  const saveBarId = isEdit ? "edit-volume-offer-save-bar" : "create-volume-offer-save-bar";

  const actionData = useActionData();
  const navigation = useNavigation();
  const submit = useSubmit();
  const [searchParams, setSearchParams] = useSearchParams();
  const shopify = useAppBridge();

  const currencySymbol = useMemo(() => getCurrencySymbol(shopCurrency), [shopCurrency]);
  const timeOptions = useMemo(() => generateTimeOptions(), []);
  const todayStr = useMemo(() => getShopTodayDate(shopTimezone), [shopTimezone]);
  const defaultStartTime = currentTime || "00:00:00";

  const lastHandledActionRef = useRef(null);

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
      shopify.toast.show("Volume offer updated successfully!");
      if (searchParams.has("saved")) {
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete("saved");
          return next;
        }, { replace: true });
      }
    }
  }, [isEdit, actionData, searchParams, shopify, setSearchParams, offer]);

  const initialTiers = useMemo(() => {
    if (isEdit && offer?.tiers && offer.tiers.length > 0) {
      const lastDefaultIdx = offer.tiers.reduce(
        (acc, t, idx) => (t?.df === true || t?.df === "true" || t?.isDefault === true || t?.isDefault === "true" ? idx : acc),
        -1
      );
      const resolvedDefaultIdx = lastDefaultIdx >= 0 ? lastDefaultIdx : 0;
      return offer.tiers.map((t, i) =>
        normalizeTier({ ...t, isDefault: i === resolvedDefaultIdx, df: i === resolvedDefaultIdx ? true : undefined }, i, true)
      );
    }
    return DEFAULT_TIERS;
  }, [isEdit, offer]);

  const [title, setTitle] = useState(isEdit ? offer?.title || "" : "");
  const [widgetTitle, setWidgetTitle] = useState(isEdit ? offer?.widgetTitle || "" : "");
  const [products, setProducts] = useState(isEdit ? offer?.products || [] : []);
  const [tiers, setTiers] = useState(initialTiers);
  const [expandedIndices, setExpandedIndices] = useState({ 0: true });

  const [combinesWithProduct, setCombinesWithProduct] = useState(isEdit ? Boolean(offer?.combinesWithProduct) : false);
  const [combinesWithOrder, setCombinesWithOrder] = useState(isEdit ? Boolean(offer?.combinesWithOrder) : false);
  const [combinesWithShipping, setCombinesWithShipping] = useState(isEdit ? Boolean(offer?.combinesWithShipping) : false);

  const [startsAtDate, setStartsAtDate] = useState(isEdit ? offer?.startsAtDate || "" : todayStr);
  const [startsAtTime, setStartsAtTime] = useState(isEdit ? offer?.startsAtTime || "00:00:00" : defaultStartTime);
  const [hasEndDate, setHasEndDate] = useState(isEdit ? Boolean(offer?.hasEndDate) : false);
  const [endsAtDate, setEndsAtDate] = useState(isEdit ? offer?.endsAtDate || "" : "");
  const [endsAtTime, setEndsAtTime] = useState(isEdit ? offer?.endsAtTime || "23:59:59" : "23:59:59");

  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isEdit || !offer) return;
    setTitle(offer.title || "");
    setWidgetTitle(offer.widgetTitle || "");
    setProducts(offer.products || []);
    setTiers(initialTiers);
    setCombinesWithProduct(Boolean(offer.combinesWithProduct));
    setCombinesWithOrder(Boolean(offer.combinesWithOrder));
    setCombinesWithShipping(Boolean(offer.combinesWithShipping));
    setStartsAtDate(offer.startsAtDate || "");
    setStartsAtTime(offer.startsAtTime || "00:00:00");
    setHasEndDate(Boolean(offer.hasEndDate));
    setEndsAtDate(offer.endsAtDate || "");
    setEndsAtTime(offer.endsAtTime || "23:59:59");
    setIsSaving(false);
    shopify.saveBar?.hide(saveBarId);
  }, [isEdit, offer, initialTiers, shopify, saveBarId]);

  const toggleAccordion = (index) => {
    setExpandedIndices((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  const isRedirecting = isEdit
    ? navigation.state === "loading" && navigation.location?.pathname !== `/app/offers/volume/edit/${offer?.numericId}`
    : navigation.state === "loading" && navigation.location?.pathname !== "/app/offers/volume/create";

  const isSubmitting =
    (isSaving ||
      navigation.state === "submitting" ||
      (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post")) &&
    !isRedirecting;
  const submittingIntent = navigation.formData?.get("intent");
  const isDeactivating = isEdit && isSubmitting && submittingIntent === "deactivate";
  const isDeleting = isEdit && isSubmitting && submittingIntent === "delete";
  const isActivating = isEdit && isSubmitting && submittingIntent === "activate";

  const usedProductIds = useMemo(
    () => new Set((usedMainProducts || []).map((p) => String(p.numericId))),
    [usedMainProducts]
  );

  const conflictingProducts = useMemo(
    () =>
      products.filter((p) => {
        const numId = String(p.id).split("/").pop();
        return usedProductIds.has(numId);
      }),
    [products, usedProductIds]
  );

  const conflictBanner = useMemo(() => {
    if (conflictingProducts.length === 0) return null;
    const names = conflictingProducts.map((p) => `"${p.title}"`).join(", ");
    const firstConflict = usedMainProducts.find((p) =>
      conflictingProducts.some((cp) => String(cp.id).split("/").pop() === String(p.numericId))
    );
    return {
      message: `${names} already has an active volume offer. Please deactivate or remove it from the existing offer first.`,
      url: firstConflict?.editUrl || null,
    };
  }, [conflictingProducts, usedMainProducts]);

  const handleOpenProductPicker = async () => {
    try {
      const selection = products.map((p) => ({
        id: p.id,
        variants: (p.variants || []).map((v) => ({ id: typeof v === "object" ? v.id : v })),
      }));

      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        action: "select",
        filter: { archived: false, draft: false, query: "status:active" },
        selectionIds: selection,
        initialSelectionIds: selection,
      });

      if (selected && Array.isArray(selected)) {
        setProducts(
          selected.map((p) => {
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
              variants: (p.variants || []).map((v) => ({ id: v.id, title: v.title, price: v.price })),
            };
          })
        );
      }
    } catch (err) {
      console.warn("Product picker error or cancelled:", err);
    }
  };

  const handleRemoveProduct = (productId) => {
    setProducts((prev) => prev.filter((p) => p.id !== productId));
  };

  const handleAddTier = () => {
    setTiers((prev) => {
      const last = prev[prev.length - 1];
      const nextQty = last ? Number(last.quantity || last.mq) + 1 : 2;
      const nextDisc = last ? Math.min(100, Number(last.value || last.d) + 10) : 10;
      const nextIdx = prev.length;
      setExpandedIndices((exp) => ({ ...exp, [nextIdx]: true }));
      return [
        ...prev,
        {
          quantity: nextQty,
          discountType: "percent",
          value: nextDisc,
          title: "Buy {quantity}",
          label: `Save ${nextDisc}%`,
          badge: "",
          isDefault: false,
          mq: nextQty,
          d: nextDisc,
          t: "P",
          b: "",
          s: `Save ${nextDisc}%`,
        },
      ];
    });
  };

  const handleUpdateTier = (index, field, value) => {
    setTiers((prev) => {
      const copy = [...prev];
      const current = { ...copy[index], [field]: value };
      if (field === "quantity") current.mq = value;
      if (field === "value") current.d = value;
      if (field === "discountType") {
        current.t = value === "fixed" ? "F" : value === "none" ? "N" : "P";
      }
      if (field === "badge") current.b = value;
      if (field === "label") current.s = value;
      copy[index] = current;
      return copy;
    });
  };

  const handleRemoveTier = (index) => {
    if (tiers.length <= 1) return;
    setTiers((prev) => {
      const wasDefault = Boolean(prev[index]?.isDefault || prev[index]?.df);
      const filtered = prev.filter((_, i) => i !== index);
      if (wasDefault && filtered.length > 0 && !filtered.some((t) => t.isDefault || t.df)) {
        filtered[0] = { ...filtered[0], isDefault: true, df: true };
      }
      return filtered;
    });
    setExpandedIndices((prev) => {
      const next = {};
      Object.keys(prev).forEach((k) => {
        const kNum = Number(k);
        if (kNum < index) next[kNum] = prev[kNum];
        else if (kNum > index) next[kNum - 1] = prev[kNum];
      });
      return next;
    });
  };

  const handleSetDefaultTier = (index, checked) => {
    setTiers((prev) =>
      prev.map((t, i) => ({
        ...t,
        isDefault: checked ? i === index : false,
        df: checked && i === index ? true : undefined,
      }))
    );
  };

  const maxDiscountPct = useMemo(() => {
    return tiers.reduce((max, t) => {
      const type = t.discountType || (t.t === "F" ? "fixed" : t.t === "N" ? "none" : "percent");
      if (type !== "percent") return max;
      const val = Number(t.value ?? t.d ?? 0);
      return Math.max(max, Math.min(100, val));
    }, 0);
  }, [tiers]);

  const maxFixedDiscount = useMemo(() => {
    return tiers.reduce((max, t) => {
      const type = t.discountType || (t.t === "F" ? "fixed" : t.t === "N" ? "none" : "percent");
      if (type !== "fixed") return max;
      const val = Number(t.value ?? t.d ?? 0);
      return Math.max(max, val);
    }, 0);
  }, [tiers]);

  const isDirty = isEdit
    ? Boolean(
        title !== (offer?.title || "") ||
          widgetTitle !== (offer?.widgetTitle || "") ||
          JSON.stringify(products) !== JSON.stringify(offer?.products || []) ||
          JSON.stringify(tiers) !== JSON.stringify(initialTiers) ||
          combinesWithProduct !== Boolean(offer?.combinesWithProduct) ||
          combinesWithOrder !== Boolean(offer?.combinesWithOrder) ||
          combinesWithShipping !== Boolean(offer?.combinesWithShipping) ||
          startsAtDate !== (offer?.startsAtDate || "") ||
          startsAtTime !== (offer?.startsAtTime || "00:00:00") ||
          hasEndDate !== Boolean(offer?.hasEndDate) ||
          endsAtDate !== (offer?.endsAtDate || "") ||
          endsAtTime !== (offer?.endsAtTime || "23:59:59")
      )
    : Boolean(
        title.trim() !== "Quantity Breaks (Buy More, Save More)" ||
          widgetTitle.trim() !== "" ||
          products.length > 0 ||
          tiers.length !== 3 ||
          combinesWithOrder ||
          combinesWithProduct ||
          combinesWithShipping ||
          startsAtDate !== todayStr ||
          startsAtTime !== defaultStartTime ||
          hasEndDate ||
          endsAtDate !== ""
      );

  const showSaveBar = (isDirty || isSubmitting) && !isRedirecting;

  useEffect(() => {
    if (isRedirecting) {
      setIsSaving(false);
      shopify.saveBar?.hide(saveBarId);
    }
  }, [isRedirecting, shopify, saveBarId]);

  useEffect(() => {
    if (navigation.state === "idle") {
      setIsSaving(false);
    }
  }, [navigation.state]);

  useEffect(() => {
    return () => {
      shopify.saveBar?.hide(saveBarId);
    };
  }, [shopify, saveBarId]);

  const handleDiscard = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    if (isEdit && offer) {
      setTitle(offer.title || "");
      setWidgetTitle(offer.widgetTitle || "");
      setProducts(offer.products || []);
      setTiers(initialTiers);
      setCombinesWithProduct(Boolean(offer.combinesWithProduct));
      setCombinesWithOrder(Boolean(offer.combinesWithOrder));
      setCombinesWithShipping(Boolean(offer.combinesWithShipping));
      setStartsAtDate(offer.startsAtDate || "");
      setStartsAtTime(offer.startsAtTime || "00:00:00");
      setHasEndDate(Boolean(offer.hasEndDate));
      setEndsAtDate(offer.endsAtDate || "");
      setEndsAtTime(offer.endsAtTime || "23:59:59");
    } else {
      setTitle("Quantity Breaks (Buy More, Save More)");
      setWidgetTitle("");
      setProducts([]);
      setTiers(DEFAULT_TIERS);
      setExpandedIndices({ 0: true });
      setCombinesWithOrder(false);
      setCombinesWithProduct(false);
      setCombinesWithShipping(false);
      setStartsAtDate(todayStr);
      setStartsAtTime(defaultStartTime);
      setHasEndDate(false);
      setEndsAtDate("");
      setEndsAtTime("23:59:59");
    }
    setIsSaving(false);
    shopify.saveBar?.hide(saveBarId);
  };

  useEffect(() => {
    if (actionData?.error) {
      setIsSaving(false);
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  const handleSubmit = (intent = "update") => {
    if (!isEdit || intent === "update") {
      if (!title.trim()) {
        shopify.toast.show("Please enter an offer title", { isError: true });
        return;
      }
      if (products.length === 0) {
        shopify.toast.show("Please select at least one Product", { isError: true });
        return;
      }
      if (tiers.length === 0) {
        shopify.toast.show("Please add at least one discount tier", { isError: true });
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
    }

    setIsSaving(true);
    try {
      shopify.loading(true);
    } catch {
      // Ignore loading indicator error
    }

    const formData = new FormData();
    if (isEdit) formData.append("intent", intent);
    formData.append("title", title.trim());
    formData.append("widgetTitle", widgetTitle.trim());
    formData.append("products", JSON.stringify(products));
    formData.append("tiers", JSON.stringify(tiers));
    formData.append("combinesWithOrder", String(combinesWithOrder));
    formData.append("combinesWithProduct", String(combinesWithProduct));
    formData.append("combinesWithShipping", String(combinesWithShipping));
    formData.append("startsAtDate", startsAtDate);
    formData.append("startsAtTime", startsAtTime);
    formData.append("hasEndDate", String(hasEndDate));
    if (hasEndDate && endsAtDate) {
      formData.append("endsAtDate", endsAtDate);
      formData.append("endsAtTime", endsAtTime);
    }

    submit(formData, { method: "post" });
  };

  const isDeactivatedOrExpired = isEdit && offer?.status !== "ACTIVE";
  const statusBadgeTone =
    offer?.computedStatus === "ACTIVE"
      ? "success"
      : offer?.computedStatus === "SCHEDULED"
        ? "info"
        : "attention";

  return (
    <s-page heading={isEdit ? title || "Edit Volume Discount Offer" : "Create Volume Discount Offer"}>
      <s-link slot="breadcrumb-actions" href="/app/offers">
        All Discounts
      </s-link>

      {isEdit && (
        <>
          <s-button
            slot="secondary-actions"
            commandFor="offer-actions"
            loading={isActivating ? "true" : undefined}
            disabled={isSubmitting ? "true" : undefined}
          >
            More actions
          </s-button>

          <s-menu id="offer-actions" accessibilityLabel="Offer actions">
            {isDeactivatedOrExpired ? (
              <s-button
                onClick={() => handleSubmit("activate")}
                loading={isActivating ? "true" : undefined}
                disabled={isSubmitting ? "true" : undefined}
              >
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

          <s-modal id="deactivate-offer-modal" heading="Deactivate offer?">
            <s-stack gap="base">
              <s-paragraph>
                Are you sure you want to deactivate <b>&ldquo;{title || offer?.title}&rdquo;</b>? Customers will no longer receive this discount at checkout.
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
              onClick={() => handleSubmit("deactivate")}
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

          <s-modal id="delete-offer-modal" heading="Delete offer?">
            <s-stack gap="base">
              <s-paragraph>
                Are you sure you want to delete <b>&ldquo;{title || offer?.title}&rdquo;</b>?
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
              onClick={() => handleSubmit("delete")}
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
        </>
      )}

      <SaveBar id={saveBarId} open={showSaveBar}>
        <button
          type="button"
          variant="primary"
          onClick={() => handleSubmit("update")}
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
          handleSubmit("update");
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

          {conflictBanner && (
            <s-banner
              tone="critical"
              heading="Product already has an active volume offer"
              dismissible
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
                  placeholder="e.g. Volume Discount (Buy More, Save More)"
                  value={title}
                  maxLength={60}
                  onInput={(e) => setTitle(e.target.value.toUpperCase().slice(0, 60))}
                  details={`Shown in UPPERCASE at checkout (${title.length}/60).`}
                  required
                ></s-text-field>
              </s-grid-item>
              <s-grid-item gridColumn="span 3">
                <s-number-field
                  label="Max discount"
                  name="percentage"
                  min="1"
                  max="100"
                  step="1"
                  suffix="%"
                  placeholder="20"
                  value={maxDiscountPct}
                  readOnly
                  details="Auto-calculated from highest tier"
                ></s-number-field>
              </s-grid-item>

              <s-grid-item gridColumn="span 10">
                <s-text-field
                  label="Storefront heading"
                  name="widgetTitle"
                  placeholder="e.g. Buy More, Save More (leave blank for default)"
                  value={widgetTitle}
                  maxLength={80}
                  onInput={(e) => setWidgetTitle(e.target.value.slice(0, 80))}
                  details="Custom heading shown above the quantity breaks widget on the storefront for this offer."
                ></s-text-field>
              </s-grid-item>
            </s-grid>
          </s-section>

          <s-section heading="1. Choose eligible products">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Choose the product page(s) where this volume discount widget will appear and apply.
              </s-paragraph>

              <s-stack gap="base">
                <s-stack
                  background="subdued"
                  padding="small"
                  borderRadius="base"
                  direction="inline"
                  justifyContent="space-between"
                  alignItems="center"
                >
                  <s-text weight="bold">{products.length} Product(s) selected</s-text>
                  <s-button type="button" variant="primary" onClick={handleOpenProductPicker}>
                    Browse Products
                  </s-button>
                </s-stack>

                {products.length > 0 ? (
                  <s-box>
                    {products.map((p, idx) => (
                      <div key={p.id}>
                        {idx > 0 && <s-divider />}
                        <s-box padding="small-300">
                          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                            <s-stack direction="inline" gap="base" alignItems="center">
                              {p.image ? (
                                <s-thumbnail id={idx} src={p.image} alt={p.title} size="small" />
                              ) : (
                                <s-thumbnail id={idx} alt={p.title} size="small" />
                              )}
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
                                handleRemoveProduct(p.id);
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
            </s-stack>
          </s-section>

          <s-section heading="Discount options">
            <s-stack gap="base">
              <s-box borderRadius="base" border="base" background="base">
                {tiers.map((tier, idx) => {
                  const isExpanded = Boolean(expandedIndices[idx]);
                  return (
                    <s-box key={idx}>
                      {idx > 0 && <s-divider color="strong" />}

                      <s-clickable
                        onClick={() => toggleAccordion(idx)}
                        accessibilityLabel={`Toggle Option ${idx + 1}`}
                        padding="base"
                      >
                        <s-stack direction="inline" gap="small" alignItems="center" justifyContent="space-between">
                          <s-stack direction="inline" gap="small-300" alignItems="center">
                            <s-icon type={isExpanded ? "chevron-up" : "chevron-down"} />
                            <s-text weight="bold" size="small">
                              Option {idx + 1}
                            </s-text>
                            {tier.isDefault && <s-badge tone="info">Default</s-badge>}
                          </s-stack>
                          <s-button
                            accessibilityLabel={`Remove Option ${idx + 1}`}
                            variant="primary"
                            tone="critical"
                            icon="delete"
                            disabled={tiers.length <= 1 ? "true" : undefined}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRemoveTier(idx);
                            }}
                          />
                        </s-stack>
                      </s-clickable>

                      <s-box
                        padding="base"
                        paddingBlockStart="none"
                        display={isExpanded ? "auto" : "none"}
                      >
                        <s-box paddingBlockStart="small">
                          <s-box padding="base" background="subdued" borderRadius="base">
                            <s-stack gap="base">
                              <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                                <s-number-field
                                  label="Quantity"
                                  min="1"
                                  step="1"
                                  value={String(tier.quantity || tier.mq || 1)}
                                  onInput={(e) => handleUpdateTier(idx, "quantity", parseInt(e.target.value, 10) || 1)}
                                ></s-number-field>

                                <s-select
                                  label="Discount type"
                                  value={tier.discountType || (tier.t === "F" ? "fixed" : tier.d === 0 || tier.t === "N" ? "none" : "percent")}
                                  onChange={(e) => {
                                    const newType = e.target.value;
                                    handleUpdateTier(idx, "discountType", newType);
                                    if (newType === "none") {
                                      handleUpdateTier(idx, "value", 0);
                                      handleUpdateTier(idx, "d", 0);
                                      handleUpdateTier(idx, "t", "N");
                                    } else if (newType === "fixed") {
                                      handleUpdateTier(idx, "t", "F");
                                    } else {
                                      handleUpdateTier(idx, "t", "P");
                                    }
                                  }}
                                >
                                  <s-option value="none">No discount</s-option>
                                  <s-option value="percent">% discount</s-option>
                                  <s-option value="fixed">Fixed amount discount</s-option>
                                </s-select>

                                <s-number-field
                                  label="Value"
                                  min="0"
                                  max={tier.discountType === "percent" ? "100" : undefined}
                                  step="1"
                                  value={String(tier.value ?? tier.d ?? 0)}
                                  disabled={tier.discountType === "none" ? "true" : undefined}
                                  prefix={tier.discountType === "fixed" ? currencySymbol : undefined}
                                  suffix={tier.discountType === "percent" ? "%" : undefined}
                                  onInput={(e) => {
                                    const val = parseFloat(e.target.value) || 0;
                                    handleUpdateTier(idx, "value", val);
                                    handleUpdateTier(idx, "d", val);
                                  }}
                                ></s-number-field>
                              </s-grid>

                              <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                                <s-text-field
                                  label="Title"
                                  placeholder="Buy {quantity}"
                                  value={tier.title || "Buy {quantity}"}
                                  maxLength={40}
                                  onInput={(e) => handleUpdateTier(idx, "title", e.target.value.slice(0, 40))}
                                ></s-text-field>

                                <s-text-field
                                  label="Label"
                                  placeholder="Standard"
                                  value={tier.label ?? tier.s ?? ""}
                                  maxLength={40}
                                  onInput={(e) => {
                                    const val = e.target.value.slice(0, 40);
                                    handleUpdateTier(idx, "label", val);
                                    handleUpdateTier(idx, "s", val);
                                  }}
                                ></s-text-field>

                                <s-text-field
                                  label="Badge"
                                  placeholder="e.g. Most popular"
                                  value={tier.badge ?? tier.b ?? ""}
                                  maxLength={30}
                                  onInput={(e) => {
                                    const val = e.target.value.slice(0, 30);
                                    handleUpdateTier(idx, "badge", val);
                                    handleUpdateTier(idx, "b", val);
                                  }}
                                ></s-text-field>
                              </s-grid>

                              <s-checkbox
                                label="Selected by default"
                                checked={Boolean(tier.isDefault)}
                                onChange={(e) => handleSetDefaultTier(idx, e.currentTarget.checked)}
                                details="When customers view the product page, this tier option will be pre-selected."
                              />
                            </s-stack>
                          </s-box>
                        </s-box>
                      </s-box>
                    </s-box>
                  );
                })}
              </s-box>

              <div>
                <s-button type="button" onClick={handleAddTier} variant="secondary">
                  + Add option
                </s-button>
              </div>
            </s-stack>
          </s-section>

          <OfferScheduleSection
            shopTimezone={shopTimezone}
            timezoneAbbr={timezoneAbbr}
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
            timeOptions={timeOptions}
          />

          <s-section heading="Combinations">
            <s-grid
              gridTemplateColumns="auto minmax(0, 1fr)"
              gap="base"
              alignItems="start"
            >
              <s-box padding="small" background="subdued" borderRadius="base">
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

      <s-section slot="aside" heading="Summary">
        <s-badge slot="supplemental" tone={isEdit ? statusBadgeTone : "success"}>
          {isEdit ? offer?.computedStatus : "Active"}
        </s-badge>
        <s-stack gap="base">
          <s-stack gap="tight">
            <s-text weight="bold">Offer title</s-text>
            <s-paragraph tone={title.trim() ? "default" : "subdued"}>
              {title.trim() || "No title set"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Max discount</s-text>
            <s-paragraph tone="subdued">
              • {maxDiscountPct > 0 && maxFixedDiscount > 0
                ? `Up to ${maxDiscountPct}% or ${currencySymbol}${maxFixedDiscount} off (highest tier)`
                : maxDiscountPct > 0
                  ? `${maxDiscountPct}% off (highest tier)`
                  : maxFixedDiscount > 0
                    ? `${currencySymbol}${maxFixedDiscount} off total (highest tier)`
                    : "No discount configured"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Eligible product(s)</s-text>
            {products.length > 0 ? (
              products.map((p) => (
                <s-paragraph key={p.id} tone="subdued">
                  • {p.title}
                </s-paragraph>
              ))
            ) : (
              <s-paragraph tone="subdued">• No products selected</s-paragraph>
            )}
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Configured options</s-text>
            {tiers.length > 0 ? (
              tiers.map((t, i) => {
                const qty = t.quantity || t.mq || 1;
                const val = t.value ?? t.d ?? 0;
                const discLabel =
                  t.discountType === "none" || val === 0
                    ? "Standard price"
                    : t.discountType === "fixed" || t.t === "F"
                      ? `${currencySymbol}${val} off`
                      : `${val}% off`;
                const badgeText = t.badge || t.b;
                return (
                  <s-paragraph key={i} tone="subdued">
                    • Buy {qty}: {discLabel} {badgeText ? `[${badgeText}]` : ""} {t.isDefault ? "• (Default)" : ""}
                  </s-paragraph>
                );
              })
            ) : (
              <s-paragraph tone="subdued">• No options configured</s-paragraph>
            )}
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Active dates</s-text>
            <s-paragraph tone="subdued">
              • Starts {startsAtDate || todayStr} at {formatTime12h(startsAtTime)} ({timezoneAbbr})
              {hasEndDate && endsAtDate ? ` • Ends ${endsAtDate} at ${formatTime12h(endsAtTime)} (${timezoneAbbr})` : ""}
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
              When a customer purchases qualifying quantities of the selected product, the corresponding tiered discount will be applied automatically at checkout.
            </s-paragraph>
          </s-stack>
        </s-stack>
      </s-section>

      <VolumeWidgetPreview
        title={title}
        widgetTitle={widgetTitle}
        products={products}
        tiers={tiers}
        shopDomain={shop || offer?.shop}
        shopCurrency={shopCurrency}
        widgetSettings={widgetSettings}
      />

      {isEdit && (
        <s-section slot="aside" heading="Performance">
          <s-stack gap="base">
            <s-stack direction="inline" justifyContent="space-between" alignItems="center">
              <s-text tone="subdued">Times used</s-text>
              <s-text weight="bold">{offer?.usageCount || 0} times</s-text>
            </s-stack>
            <s-divider />
            <s-stack direction="inline" justifyContent="space-between" alignItems="center">
              <s-text tone="subdued">Total sales</s-text>
              <s-text weight="bold">${(offer?.totalRevenue || 0).toFixed(2)}</s-text>
            </s-stack>
            <s-divider />
            <s-stack direction="inline" justifyContent="space-between" alignItems="center">
              <s-text tone="subdued">Total discount</s-text>
              <s-text weight="bold">${(offer?.totalDiscountAmount || 0).toFixed(2)}</s-text>
            </s-stack>
          </s-stack>
        </s-section>
      )}
    </s-page>
  );
}

