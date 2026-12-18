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
import OfferScheduleSection from "../time-schedule/OfferScheduleSection";
import MixMatchWidgetPreview from "../Preview/MixMatchWidgetPreview";
import ThemeBlockStatusBanner from "../ThemeBlockStatusBanner";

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

function formatCurrency(amount, code) {
  if (amount == null || amount === "") return "";
  const value = typeof amount === "number" ? amount : parseFloat(String(amount).replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(value)) return String(amount);
  if (!code) return value.toFixed(2);
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: code }).format(value);
  } catch {
    return value.toFixed(2);
  }
}

export default function MixMatchForm({ mode = "create", ...loaderData }) {
  const isEdit = mode === "edit";
  const {
    offer: loadedOffer,
    shopTimezone,
    timezoneAbbr,
    currentTime,
    shop,
    shopCurrency,
    usedMainProducts,
    usedCollections,
    widgetSettings,
    themeBlockStatus,
  } = loaderData;

  const usedColsMap = useMemo(
    () => new Map((usedCollections || []).map((c) => [String(c.collectionId), c])),
    [usedCollections]
  );

  const actionData = useActionData();
  const navigation = useNavigation();
  const submit = useSubmit();
  const [searchParams, setSearchParams] = useSearchParams();
  const shopify = useAppBridge();

  const currencySymbol = useMemo(() => getCurrencySymbol(shopCurrency), [shopCurrency]);
  const todayStr = useMemo(() => getShopTodayDate(shopTimezone), [shopTimezone]);
  const defaultStartTime = currentTime || "00:00:00";
  const timeOptions = useMemo(() => generateTimeOptions(), []);
  const createOfferDefaults = useMemo(() => ({
    title: "Build a Box / Mix & Match Bundle",
    widgetTitle: "",
    widgetSubtitle: "",
    displayMode: "SPECIFIC_PRODUCTS",
    applyTo: "COLLECTIONS",
    minItems: 3,
    maxItems: 6,
    maxQuantityPerProduct: "",
    eligibleProducts: [],
    eligibleCollections: [],
    targetProducts: [],
    tiers: [
      { items: 3, discountType: "PERCENTAGE", discountValue: 10, label: "Pick 3, save 10%" },
      { items: 4, discountType: "PERCENTAGE", discountValue: 15, label: "Pick 4, save 15%" },
      { items: 6, discountType: "PERCENTAGE", discountValue: 20, label: "Pick 6, save 20%" },
    ],
    combinesWithProduct: false,
    combinesWithOrder: false,
    combinesWithShipping: false,
    startsAtDate: todayStr,
    startsAtTime: defaultStartTime,
    hasEndDate: false,
    endsAtDate: "",
    endsAtTime: "23:59:59",
    status: "ACTIVE",
    computedStatus: "ACTIVE",
    usageCount: 0,
    totalRevenue: 0,
    totalDiscountAmount: 0,
  }), [todayStr, defaultStartTime]);
  const offer = isEdit ? loadedOffer : createOfferDefaults;

  const lastHandledActionRef = useRef(null);

  // Toast notifications for redirect actions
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
      shopify.toast.show("Mix & Match offer updated successfully!");
      if (searchParams.has("saved")) {
        setSearchParams((prev) => {
          const next = new URLSearchParams(prev);
          next.delete("saved");
          return next;
        }, { replace: true });
      }
    }
  }, [isEdit, actionData, searchParams, shopify, setSearchParams, offer]);

  // Initial State derived from loader offer
  const initialTiers = useMemo(() => {
    return offer.tiers && offer.tiers.length > 0
      ? offer.tiers
      : [
        { items: 3, discountType: "PERCENTAGE", discountValue: 10, label: "Pick 3, save 10%" },
        { items: 4, discountType: "PERCENTAGE", discountValue: 15, label: "Pick 4, save 15%" },
        { items: 6, discountType: "PERCENTAGE", discountValue: 20, label: "Pick 6, save 20%" },
      ];
  }, [offer.tiers]);

  const initialApplyTo =
    offer.applyTo === "PRODUCTS" || offer.applyTo === "COLLECTIONS"
      ? offer.applyTo
      : ((offer.eligibleCollections || []).length > 0 || !isEdit ? "COLLECTIONS" : "PRODUCTS");

  const [title, setTitle] = useState(offer.title || "");
  const [widgetTitle, setWidgetTitle] = useState(offer.widgetTitle || "");
  const [widgetSubtitle, setWidgetSubtitle] = useState(offer.widgetSubtitle || "");
  const [displayMode, setDisplayMode] = useState(offer.displayMode || "SPECIFIC_PRODUCTS");
  const [applyTo, setApplyTo] = useState(initialApplyTo);

  const [eligibleProducts, setEligibleProducts] = useState(offer.eligibleProducts || []);
  const [eligibleCollections, setEligibleCollections] = useState(offer.eligibleCollections || []);
  const [targetProducts, setTargetProducts] = useState(offer.targetProducts || []);

  const [minItems, setMinItems] = useState(offer.minItems || 3);
  const [maxItems, setMaxItems] = useState(offer.maxItems || 6);
  const [maxQuantityPerProduct, setMaxQuantityPerProduct] = useState(offer.maxQuantityPerProduct ? String(offer.maxQuantityPerProduct) : "");

  const [tiers, setTiers] = useState(initialTiers);
  const [expandedIndices, setExpandedIndices] = useState({ 0: true });

  const [combinesWithProduct, setCombinesWithProduct] = useState(Boolean(offer.combinesWithProduct));
  const [combinesWithOrder, setCombinesWithOrder] = useState(Boolean(offer.combinesWithOrder));
  const [combinesWithShipping, setCombinesWithShipping] = useState(Boolean(offer.combinesWithShipping));

  const [startsAtDate, setStartsAtDate] = useState(offer.startsAtDate || "");
  const [startsAtTime, setStartsAtTime] = useState(offer.startsAtTime || "00:00:00");
  const [hasEndDate, setHasEndDate] = useState(Boolean(offer.hasEndDate));
  const [endsAtDate, setEndsAtDate] = useState(offer.endsAtDate || "");
  const [endsAtTime, setEndsAtTime] = useState(offer.endsAtTime || "23:59:59");

  // Sync state if offer changes from server
  useEffect(() => {
    if (!isEdit) return;
    setTitle(offer.title || "");
    setWidgetTitle(offer.widgetTitle || "");
    setWidgetSubtitle(offer.widgetSubtitle || "");
    setDisplayMode(offer.displayMode || "SPECIFIC_PRODUCTS");
    setApplyTo(
      offer.applyTo === "PRODUCTS" || offer.applyTo === "COLLECTIONS"
        ? offer.applyTo
        : ((offer.eligibleCollections || []).length > 0 ? "COLLECTIONS" : "PRODUCTS")
    );
    setEligibleProducts(offer.eligibleProducts || []);
    setEligibleCollections(offer.eligibleCollections || []);
    setTargetProducts(offer.targetProducts || []);
    setMinItems(offer.minItems || 3);
    setMaxItems(offer.maxItems || 6);
    setMaxQuantityPerProduct(offer.maxQuantityPerProduct ? String(offer.maxQuantityPerProduct) : "");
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
    shopify.saveBar?.hide(isEdit ? "edit-mix-match-offer-save-bar" : "create-mix-match-offer-save-bar");
  }, [offer, initialTiers, isEdit, shopify]);

  const toggleAccordion = (index) => {
    setExpandedIndices((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  const [isSaving, setIsSaving] = useState(false);
  const currentPath = isEdit ? `/app/offers/mix-match/edit/${offer.numericId}` : "/app/offers/mix-match/create";
  const isRedirecting = navigation.state === "loading" && navigation.location?.pathname !== currentPath;
  const isSubmitting = (isSaving || navigation.state === "submitting" || (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post")) && !isRedirecting;
  const submittingIntent = navigation.formData?.get("intent");
  const isDeactivating = isSubmitting && submittingIntent === "deactivate";
  const isDeleting = isSubmitting && submittingIntent === "delete";
  const isActivating = isSubmitting && submittingIntent === "activate";

  // Conflict banner state (matching Paired / Add-ons offers)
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

  // Product Picker for Eligible Pool
  const handleOpenEligibleProductPicker = async () => {
    try {
      const selection = buildResourceSelection(eligibleProducts);

      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        action: "select",
        filter: { archived: false, draft: false, query: "status:active" },
        selectionIds: selection,
        initialSelectionIds: selection,
      });

      if (selected && Array.isArray(selected)) {
        let validSelected = selected;

        if (displayMode === "ALL_ELIGIBLE") {
          const usedIdMap = new Map((usedMainProducts || []).map((u) => [String(u.numericId), u]));
          const conflictingItems = [];
          validSelected = [];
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
              heading: "Item already targeted in an active offer",
              message: "These selected products already have an active Mix & Match offer:",
              items: conflictingItems,
              url: firstConflictLink,
            });
          } else {
            setConflictBanner(null);
          }
        }

        setEligibleProducts(
          validSelected.map((p) => {
            const image =
              p.images?.[0]?.originalSrc ||
              p.images?.[0]?.src ||
              p.featuredImage?.url ||
              p.image?.src ||
              "";
            const rawPrice = p.variants?.[0]?.price ?? p.price ?? "";
            const price = rawPrice ? String(rawPrice) : "";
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
      console.warn("Eligible product picker error or cancelled:", err);
    }
  };

  const handleRemoveEligibleProduct = (productId) => {
    setEligibleProducts((prev) => {
      const next = prev.filter((p) => p.id !== productId);
      if (displayMode === "ALL_ELIGIBLE") {
        const usedIdMap = new Map((usedMainProducts || []).map((u) => [String(u.numericId), u]));
        const remainingConflicts = next.filter((p) => usedIdMap.has(String(p.id).split("/").pop()));
        if (remainingConflicts.length === 0) {
          setConflictBanner(null);
        }
      }
      return next;
    });
  };

  // Collection Picker for Eligible Pool
  const handleOpenCollectionPicker = async () => {
    try {
      const selection = eligibleCollections.map((c) => ({ id: c.id }));
      const selected = await shopify.resourcePicker({
        type: "collection",
        multiple: true,
        action: "select",
        selectionIds: selection,
        initialSelectionIds: selection,
      });

      if (selected && Array.isArray(selected)) {
        if (displayMode === "ALL_ELIGIBLE") {
          const conflictingCols = [];
          const validSelected = [];
          let firstConflictLink = null;

          selected.forEach((c) => {
            const normId = String(c.id).split("/").pop();
            if (usedColsMap.has(normId)) {
              const conflict = usedColsMap.get(normId);
              conflictingCols.push(`"${c.title}" (in offer: "${conflict.offerTitle}")`);
              if (!firstConflictLink && conflict.editUrl) firstConflictLink = conflict.editUrl;
            } else {
              validSelected.push(c);
            }
          });

          if (conflictingCols.length > 0) {
            setConflictBanner({
              heading: "Collection already targeted in an active offer",
              message: `Collection ${conflictingCols.join(", ")} is already targeted in an active offer with "All eligible product pages". Please choose another collection or deactivate the existing offer.`,
              url: firstConflictLink,
            });
          } else {
            setConflictBanner(null);
          }

          const mapPickedCollection = (c) => ({
            id: c.id,
            title: c.title,
            handle: c.handle || "",
            image:
              c.image?.originalSrc ||
              c.image?.url ||
              c.image?.src ||
              (typeof c.image === "string" ? c.image : ""),
          });

          setEligibleCollections(validSelected.map(mapPickedCollection));
        } else {
          setEligibleCollections(
            selected.map((c) => ({
              id: c.id,
              title: c.title,
              handle: c.handle || "",
              image:
                c.image?.originalSrc ||
                c.image?.url ||
                c.image?.src ||
                (typeof c.image === "string" ? c.image : ""),
            }))
          );
        }
      }
    } catch (err) {
      console.warn("Collection picker error or cancelled:", err);
    }
  };

  const handleRemoveCollection = (collectionId) => {
    setEligibleCollections((prev) => {
      const next = prev.filter((c) => c.id !== collectionId);
      if (displayMode === "ALL_ELIGIBLE") {
        const remainingConflicts = next.filter((c) => usedColsMap.has(String(c.id).split("/").pop()));
        if (remainingConflicts.length === 0) {
          setConflictBanner(null);
        }
      }
      return next;
    });
  };

  // Anchor Product Picker for Specific Product Display
  const handleOpenAnchorProductPicker = async () => {
    try {
      const selection = buildResourceSelection(targetProducts);

      const selected = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        action: "select",
        filter: { archived: false, draft: false, query: "status:active" },
        selectionIds: selection,
        initialSelectionIds: selection,
      });

      if (selected && Array.isArray(selected)) {
        const usedIdMap = new Map((usedMainProducts || []).map((u) => [String(u.numericId), u]));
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
            heading: "Product already has an active offer",
            message: "These selected products already have an active Mix & Match offer:",
            items: conflictingItems,
            url: firstConflictLink,
          });
        } else {
          setConflictBanner(null);
        }

        setTargetProducts(
          validSelected.map((p) => {
            const image =
              p.images?.[0]?.originalSrc ||
              p.images?.[0]?.src ||
              p.featuredImage?.url ||
              p.image?.src ||
              "";
            const rawPrice = p.variants?.[0]?.price ?? p.price ?? "";
            const price = rawPrice ? String(rawPrice) : "";
            return {
              id: p.id,
              title: p.title,
              handle: p.handle || "",
              image,
              price,
            };
          })
        );
      }
    } catch (err) {
      console.warn("Anchor product picker error or cancelled:", err);
    }
  };

  const handleRemoveAnchorProduct = (productId) => {
    setTargetProducts((prev) => {
      const next = prev.filter((p) => p.id !== productId);
      if (displayMode === "SPECIFIC_PRODUCTS") {
        const usedIdMap = new Map((usedMainProducts || []).map((u) => [String(u.numericId), u]));
        const remainingConflicts = next.filter((p) => usedIdMap.has(String(p.id).split("/").pop()));
        if (remainingConflicts.length === 0) {
          setConflictBanner(null);
        }
      }
      return next;
    });
  };

  // Handle switching Eligible Pool Type (Collections OR Products)
  const handleApplyToChange = (newApplyTo) => {
    setApplyTo(newApplyTo);
    if (displayMode !== "ALL_ELIGIBLE") {
      return;
    }
    if (newApplyTo === "COLLECTIONS") {
      const conflictingCols = [];
      let firstConflictLink = null;
      (eligibleCollections || []).forEach((c) => {
        const numId = String(c.id).split("/").pop();
        if (usedColsMap.has(numId)) {
          const conflict = usedColsMap.get(numId);
          conflictingCols.push(`"${c.title}" (in offer: "${conflict.offerTitle}")`);
          if (!firstConflictLink && conflict.editUrl) firstConflictLink = conflict.editUrl;
        }
      });
      if (conflictingCols.length > 0) {
        setConflictBanner({
          heading: "Collection already targeted in an active offer",
          message: `Collection ${conflictingCols.join(", ")} is already targeted in an active offer with "All eligible product pages". Please choose another collection or deactivate the existing offer.`,
          url: firstConflictLink,
        });
      } else {
        setConflictBanner(null);
      }
    } else {
      const usedIdMap = new Map((usedMainProducts || []).map((u) => [String(u.numericId), u]));
      const conflictingProducts = [];
      let firstConflictLink = null;
      (eligibleProducts || []).forEach((p) => {
        const numId = String(p.id).split("/").pop();
        if (usedIdMap.has(numId)) {
          const conflict = usedIdMap.get(numId);
          conflictingProducts.push(`"${p.title}" (in offer: "${conflict.offerTitle}")`);
          if (!firstConflictLink && conflict.editUrl) firstConflictLink = conflict.editUrl;
        }
      });
      if (conflictingProducts.length > 0) {
        setConflictBanner({
          heading: "Item already targeted in an active offer",
          message: "These selected products already have an active Mix & Match offer:",
          items: conflictingProducts,
          url: firstConflictLink,
        });
      } else {
        setConflictBanner(null);
      }
    }
  };

  // Handle switching Display Mode with conflict check
  const handleDisplayModeChange = (newMode) => {
    setDisplayMode(newMode);
    const usedIdMap = new Map((usedMainProducts || []).map((u) => [String(u.numericId), u]));

    if (newMode === "ALL_ELIGIBLE") {
      const conflictingProducts = [];
      const conflictingCols = [];
      let firstConflictLink = null;

      if (applyTo === "PRODUCTS") {
        (eligibleProducts || []).forEach((p) => {
          const numId = String(p.id).split("/").pop();
          if (usedIdMap.has(numId)) {
            const conflict = usedIdMap.get(numId);
            conflictingProducts.push(`"${p.title}" (in offer: "${conflict.offerTitle}")`);
            if (!firstConflictLink && conflict.editUrl) firstConflictLink = conflict.editUrl;
          }
        });
      } else {
        (eligibleCollections || []).forEach((c) => {
          const numId = String(c.id).split("/").pop();
          if (usedColsMap.has(numId)) {
            const conflict = usedColsMap.get(numId);
            conflictingCols.push(`"${c.title}" (in offer: "${conflict.offerTitle}")`);
            if (!firstConflictLink && conflict.editUrl) firstConflictLink = conflict.editUrl;
          }
        });
      }

      if (conflictingProducts.length > 0 || conflictingCols.length > 0) {
        const allItems = [...conflictingProducts, ...conflictingCols];
        setConflictBanner({
          heading: "Item already targeted in an active offer",
          message: "These selected items already have an active Mix & Match offer:",
          items: allItems,
          url: firstConflictLink,
        });
      } else {
        setConflictBanner(null);
      }
    } else {
      const conflictingItems = [];
      let firstConflictLink = null;
      (targetProducts || []).forEach((p) => {
        const numId = String(p.id).split("/").pop();
        if (usedIdMap.has(numId)) {
          const conflict = usedIdMap.get(numId);
          conflictingItems.push(`"${p.title}" (in offer: "${conflict.offerTitle}")`);
          if (!firstConflictLink && conflict.editUrl) firstConflictLink = conflict.editUrl;
        }
      });
      if (conflictingItems.length > 0) {
        setConflictBanner({
          heading: "Product already has an active offer",
          message: `${conflictingItems.join(", ")} already has an active bundle offer. A product can only have one active bundle at a time. To use it here, please remove or deactivate it from the other offer first.`,
          url: firstConflictLink,
        });
      } else {
        setConflictBanner(null);
      }
    }
  };

  // Tier operations
  const handleAddTier = () => {
    setTiers((prev) => {
      const last = prev[prev.length - 1];
      const nextItems = last ? Math.min(maxItems, last.items + 1) : minItems;
      const nextDisc = last ? Math.min(100, last.discountValue + 5) : 10;
      const nextIdx = prev.length;
      setExpandedIndices((exp) => ({ ...exp, [nextIdx]: true }));
      return [
        ...prev,
        {
          items: nextItems,
          discountType: "PERCENTAGE",
          discountValue: nextDisc,
          label: `Pick ${nextItems}, save ${nextDisc}%`,
        },
      ];
    });
  };

  const handleUpdateTier = (index, field, value) => {
    setTiers((prev) => {
      const copy = [...prev];
      const current = { ...copy[index], [field]: value };
      if (field === "items" || field === "discountValue" || field === "discountType") {
        const items = field === "items" ? value : current.items;
        const dVal = field === "discountValue" ? value : current.discountValue;
        const dType = field === "discountType" ? value : current.discountType;
        current.label = dType === "PERCENTAGE"
          ? `Pick ${items}, save ${dVal}%`
          : `Pick ${items}, save ${formatCurrency(dVal, shopCurrency)}`;
      }
      copy[index] = current;
      return copy;
    });
  };

  const handleRemoveTier = (index) => {
    if (tiers.length <= 1) return;
    setTiers((prev) => prev.filter((_, i) => i !== index));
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

  // Max discount for display
  const maxDiscountPct = useMemo(() => {
    return tiers
      .filter((t) => t.discountType === "PERCENTAGE")
      .reduce((max, t) => Math.max(max, Number(t.discountValue || 0)), 0);
  }, [tiers]);

  // Dirty State & SaveBar
  const isDirty = isEdit
    ? Boolean(
      title !== (offer.title || "") ||
      widgetTitle !== (offer.widgetTitle || "") ||
      widgetSubtitle !== (offer.widgetSubtitle || "") ||
      displayMode !== (offer.displayMode || "SPECIFIC_PRODUCTS") ||
      applyTo !== (offer.applyTo === "PRODUCTS" || offer.applyTo === "COLLECTIONS" ? offer.applyTo : ((offer.eligibleCollections || []).length > 0 ? "COLLECTIONS" : "PRODUCTS")) ||
      JSON.stringify(eligibleProducts) !== JSON.stringify(offer.eligibleProducts || []) ||
      JSON.stringify(eligibleCollections) !== JSON.stringify(offer.eligibleCollections || []) ||
      JSON.stringify(targetProducts) !== JSON.stringify(offer.targetProducts || []) ||
      minItems !== (offer.minItems || 3) ||
      maxItems !== (offer.maxItems || 6) ||
      maxQuantityPerProduct !== (offer.maxQuantityPerProduct ? String(offer.maxQuantityPerProduct) : "") ||
      JSON.stringify(tiers) !== JSON.stringify(initialTiers) ||
      combinesWithProduct !== Boolean(offer.combinesWithProduct) ||
      combinesWithOrder !== Boolean(offer.combinesWithOrder) ||
      combinesWithShipping !== Boolean(offer.combinesWithShipping) ||
      startsAtDate !== (offer.startsAtDate || "") ||
      startsAtTime !== (offer.startsAtTime || "00:00:00") ||
      hasEndDate !== Boolean(offer.hasEndDate) ||
      endsAtDate !== (offer.endsAtDate || "") ||
      endsAtTime !== (offer.endsAtTime || "23:59:59")
    )
    : Boolean(
      title.trim() !== createOfferDefaults.title ||
      widgetTitle.trim() !== "" ||
      widgetSubtitle.trim() !== "" ||
      displayMode !== "SPECIFIC_PRODUCTS" ||
      applyTo !== "COLLECTIONS" ||
      eligibleProducts.length > 0 ||
      eligibleCollections.length > 0 ||
      targetProducts.length > 0 ||
      minItems !== 3 ||
      maxItems !== 6 ||
      maxQuantityPerProduct !== "" ||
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
      shopify.saveBar?.hide(isEdit ? "edit-mix-match-offer-save-bar" : "create-mix-match-offer-save-bar");
    }
  }, [isEdit, isRedirecting, shopify]);

  useEffect(() => {
    if (navigation.state === "idle") {
      setIsSaving(false);
    }
  }, [navigation.state]);

  useEffect(() => {
    return () => {
      shopify.saveBar?.hide(isEdit ? "edit-mix-match-offer-save-bar" : "create-mix-match-offer-save-bar");
    };
  }, [isEdit, shopify]);

  const handleDiscard = (e) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    setTitle(offer.title || "");
    setWidgetTitle(offer.widgetTitle || "");
    setWidgetSubtitle(offer.widgetSubtitle || "");
    setDisplayMode(offer.displayMode || "SPECIFIC_PRODUCTS");
    setApplyTo(
      offer.applyTo === "PRODUCTS" || offer.applyTo === "COLLECTIONS"
        ? offer.applyTo
        : ((offer.eligibleCollections || []).length > 0 || !isEdit ? "COLLECTIONS" : "PRODUCTS")
    );
    setEligibleProducts(offer.eligibleProducts || []);
    setEligibleCollections(offer.eligibleCollections || []);
    setTargetProducts(offer.targetProducts || []);
    setMinItems(offer.minItems || 3);
    setMaxItems(offer.maxItems || 6);
    setMaxQuantityPerProduct(offer.maxQuantityPerProduct ? String(offer.maxQuantityPerProduct) : "");
    setTiers(initialTiers);
    if (!isEdit) setExpandedIndices({ 0: true });
    setCombinesWithProduct(Boolean(offer.combinesWithProduct));
    setCombinesWithOrder(Boolean(offer.combinesWithOrder));
    setCombinesWithShipping(Boolean(offer.combinesWithShipping));
    setStartsAtDate(offer.startsAtDate || "");
    setStartsAtTime(offer.startsAtTime || "00:00:00");
    setHasEndDate(Boolean(offer.hasEndDate));
    setEndsAtDate(offer.endsAtDate || "");
    setEndsAtTime(offer.endsAtTime || "23:59:59");
    setIsSaving(false);
    shopify.saveBar?.hide(isEdit ? "edit-mix-match-offer-save-bar" : "create-mix-match-offer-save-bar");
  };

  useEffect(() => {
    if (actionData?.error) {
      setIsSaving(false);
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify]);

  const handleSubmit = (intent = isEdit ? "update" : undefined) => {
    if (!isEdit || intent === "update") {
      if (!title.trim()) {
        shopify.toast.show("Please enter an offer title", { isError: true });
        return;
      }
      if (applyTo === "COLLECTIONS" && eligibleCollections.length === 0) {
        shopify.toast.show("Please select at least one collection", { isError: true });
        return;
      }
      if (applyTo === "PRODUCTS" && eligibleProducts.length === 0) {
        shopify.toast.show("Please select at least one product", { isError: true });
        return;
      }
      if (displayMode === "SPECIFIC_PRODUCTS" && targetProducts.length === 0) {
        shopify.toast.show("Select at least one product where the widget should appear", { isError: true });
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
    } catch (_err) {
      // ignore
    }

    const formData = new FormData();
    if (isEdit && intent) formData.append("intent", intent);
    formData.append("title", title.trim());
    formData.append("widgetTitle", widgetTitle.trim());
    formData.append("widgetSubtitle", widgetSubtitle.trim());
    formData.append("displayMode", displayMode);
    formData.append("applyTo", applyTo);
    formData.append("minItems", String(minItems));
    formData.append("maxItems", String(maxItems));
    if (maxQuantityPerProduct) {
      formData.append("maxQuantityPerProduct", String(maxQuantityPerProduct));
    }
    formData.append("eligibleProducts", JSON.stringify(applyTo === "PRODUCTS" ? eligibleProducts : []));
    formData.append("eligibleCollections", JSON.stringify(applyTo === "COLLECTIONS" ? eligibleCollections : []));
    formData.append("targetProducts", JSON.stringify(targetProducts));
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

  const handleDeactivateOffer = () => {
    handleSubmit("deactivate");
  };

  const handleDeleteOffer = () => {
    handleSubmit("delete");
  };

  const handleActivateOffer = () => {
    handleSubmit("activate");
  };

  const isDeactivatedOrExpired = offer.status !== "ACTIVE";

  const statusBadgeTone =
    offer.computedStatus === "ACTIVE"
      ? "success"
      : offer.computedStatus === "SCHEDULED"
        ? "info"
        : "attention";

  return (
    <s-page heading={isEdit ? (title || "Edit Mix & Match Offer") : "Create Mix & Match Offer"}>
      <s-link slot="breadcrumb-actions" href="/app/offers">
        All Discounts
      </s-link>

      {isEdit && (
        <>
          {/* Polaris Web Component More Actions Menu */}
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
        </>
      )}

      <SaveBar id={isEdit ? "edit-mix-match-offer-save-bar" : "create-mix-match-offer-save-bar"} open={showSaveBar}>
        <button
          type="button"
          variant="primary"
          onClick={() => handleSubmit(isEdit ? "update" : undefined)}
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
          handleSubmit(isEdit ? "update" : undefined);
        }}
      >
        <s-stack gap="base">
          {themeBlockStatus && (
            <ThemeBlockStatusBanner
              isBlockAdded={themeBlockStatus.isBlockAdded}
              deepLinkUrl={themeBlockStatus.deepLinkUrl}
              blockName={themeBlockStatus.blockName}
              description={themeBlockStatus.description}
            />
          )}

          {actionData?.error && (
            <s-banner tone="critical" heading={isEdit ? "Could not activate or update offer" : "Could not create offer"}>
              <s-paragraph>{actionData.error}</s-paragraph>
              {Array.isArray(actionData.conflictItems) && actionData.conflictItems.length > 0 && (
                <ul style={{ margin: "6px 0 4px 18px", padding: 0, lineHeight: 1.5 }}>
                  {actionData.conflictItems.slice(0, 5).map((itemText, idx) => (
                    <li key={idx}>{itemText}</li>
                  ))}
                  {actionData.conflictItems.length > 5 && (
                    <li>and {actionData.conflictItems.length - 5} more...</li>
                  )}
                </ul>
              )}
              {actionData.conflictUrl && (
                <s-button slot="secondary-actions" href={actionData.conflictUrl}>
                  View conflicting offer
                </s-button>
              )}
            </s-banner>
          )}

          {conflictBanner && (
            <s-banner
              tone="critical"
              heading={typeof conflictBanner === "object" && conflictBanner.heading ? conflictBanner.heading : "Item already has an active offer"}
              dismissible={isEdit}
              onDismiss={() => setConflictBanner(null)}
            >
              <s-paragraph>
                {typeof conflictBanner === "object" ? conflictBanner.message : conflictBanner}
              </s-paragraph>
              {typeof conflictBanner === "object" && Array.isArray(conflictBanner.items) && conflictBanner.items.length > 0 && (
                <ul style={{ margin: "6px 0 4px 18px", padding: 0, lineHeight: 1.5 }}>
                  {conflictBanner.items.slice(0, 5).map((itemText, idx) => (
                    <li key={idx}>{itemText}</li>
                  ))}
                  {conflictBanner.items.length > 5 && (
                    <li>and {conflictBanner.items.length - 5} more...</li>
                  )}
                </ul>
              )}
              {typeof conflictBanner === "object" && conflictBanner.url && (
                <s-button slot="secondary-actions" href={conflictBanner.url}>
                  View conflicting offer
                </s-button>
              )}
            </s-banner>
          )}

          {/* Section: Offer details */}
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
                  placeholder="e.g. Build a Box / Mix & Match Bundle"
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
                  placeholder="e.g. Build Your Custom Box (leave blank for default)"
                  value={widgetTitle}
                  maxLength={80}
                  onInput={(e) => setWidgetTitle(e.target.value.slice(0, 80))}
                  details="Custom heading shown above the mix & match bundle builder on the storefront."
                ></s-text-field>
              </s-grid-item>

              <s-grid-item gridColumn="span 10">
                <s-text-field
                  label="Widget subtitle"
                  name="widgetSubtitle"
                  placeholder="e.g. Select your favorite items to unlock bundle discounts"
                  value={widgetSubtitle}
                  maxLength={120}
                  onInput={(e) => setWidgetSubtitle(e.target.value.slice(0, 120))}
                  details="Subheading displayed below the widget title."
                ></s-text-field>
              </s-grid-item>
            </s-grid>
          </s-section>

          {/* Section 1: 1. Select Eligible Product(s) */}
          <s-section heading="1. Choose eligible items">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Choose whether customers build their box from selected collections or individually picked products.
              </s-paragraph>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    padding: "12px",
                    borderRadius: "8px",
                    border: `1.5px solid ${applyTo === "COLLECTIONS" ? "#111827" : "#e5e7eb"}`,
                    background: applyTo === "COLLECTIONS" ? "#f9fafb" : "#ffffff",
                  }}
                >
                  <input
                    id="apply-to-collections"
                    type="radio"
                    name="applyToRadio"
                    checked={applyTo === "COLLECTIONS"}
                    onChange={() => handleApplyToChange("COLLECTIONS")}
                    style={{ marginTop: "3px", accentColor: "#111827", cursor: "pointer" }}
                  />
                  <div>
                    <label
                      htmlFor="apply-to-collections"
                      style={{ display: "block", fontWeight: 600, fontSize: "14px", color: "#111827", cursor: "pointer" }}
                    >
                      Specific collections
                    </label>
                    <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
                      Recommended for larger catalogs. Customers pick from products inside your selected collections.
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    padding: "12px",
                    borderRadius: "8px",
                    border: `1.5px solid ${applyTo === "PRODUCTS" ? "#111827" : "#e5e7eb"}`,
                    background: applyTo === "PRODUCTS" ? "#f9fafb" : "#ffffff",
                  }}
                >
                  <input
                    id="apply-to-products"
                    type="radio"
                    name="applyToRadio"
                    checked={applyTo === "PRODUCTS"}
                    onChange={() => handleApplyToChange("PRODUCTS")}
                    style={{ marginTop: "3px", accentColor: "#111827", cursor: "pointer" }}
                  />
                  <div>
                    <label
                      htmlFor="apply-to-products"
                      style={{ display: "block", fontWeight: 600, fontSize: "14px", color: "#111827", cursor: "pointer" }}
                    >
                      Specific products
                    </label>
                    <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
                      Handpick individual products for your bundle box.
                    </div>
                  </div>
                </div>
              </div>

              {applyTo === "COLLECTIONS" ? (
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
                      {eligibleCollections.length} Collection(s) selected
                    </s-text>
                    <s-button type="button" variant="primary" onClick={handleOpenCollectionPicker}>
                      Browse Collections
                    </s-button>
                  </s-stack>

                  {eligibleCollections.length > 0 ? (
                    <s-box>
                      {eligibleCollections.map((col, idx) => (
                        <div key={col.id}>
                          {idx > 0 && <s-divider />}
                          <s-box padding="small-300">
                            <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                              <s-stack direction="inline" gap="base" alignItems="center">
                                <s-thumbnail
                                  src={col.image || undefined}
                                  alt={col.title}
                                  size="small"
                                />
                                <s-text weight="semibold">{col.title}</s-text>
                              </s-stack>
                              <s-button
                                type="button"
                                variant="primary"
                                tone="critical"
                                icon="delete"
                                accessibilityLabel={`Remove collection ${col.title}`}
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  handleRemoveCollection(col.id);
                                }}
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
              ) : (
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
                      {eligibleProducts.length} Product(s) selected
                    </s-text>
                    <s-button type="button" variant="primary" onClick={handleOpenEligibleProductPicker}>
                      Browse Products
                    </s-button>
                  </s-stack>

                  {eligibleProducts.length > 0 ? (
                    <s-box>
                      {eligibleProducts.map((p, idx) => (
                        <div key={p.id}>
                          {idx > 0 && <s-divider />}
                          <s-box padding="small-300">
                            <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                              <s-stack direction="inline" gap="base" alignItems="center">
                                <s-thumbnail
                                  src={p.image || undefined}
                                  alt={p.title}
                                  size="small"
                                />
                                <s-stack gap="extra-tight">
                                  <s-text weight="semibold">{p.title}</s-text>
                                  {p.price && (
                                    <s-text tone="subdued" size="small">
                                      {formatCurrency(p.price, shopCurrency)}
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
                                  handleRemoveEligibleProduct(p.id);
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
              )}
            </s-stack>
          </s-section>

          {/* Section 2: 2. Box Rules & Capacity */}
          <s-section heading="2. Box Rules & Capacity">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Configure box capacity, minimum items, and product limits for customers.
              </s-paragraph>

              <s-grid gridTemplateColumns="repeat(2, 1fr)" gap="base">
                <s-grid-item gridColumn="span 1">
                  <s-number-field
                    label="Minimum items"
                    min="1"
                    step="1"
                    value={String(minItems)}
                    onInput={(e) => setMinItems(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    details="Customers must select at least this many items to complete their box."
                    required
                  ></s-number-field>
                </s-grid-item>

                <s-grid-item gridColumn="span 1">
                  <s-number-field
                    label="Maximum items"
                    min={String(minItems)}
                    step="1"
                    value={String(maxItems)}
                    onInput={(e) => setMaxItems(Math.max(minItems, parseInt(e.target.value, 10) || minItems))}
                    details="Maximum capacity of items that can fit into the custom box."
                    required
                  ></s-number-field>
                </s-grid-item>

                <s-grid-item gridColumn="span 1">
                  <s-number-field
                    label="Max quantity per product"
                    min="1"
                    step="1"
                    placeholder="e.g. 2 (leave blank for unlimited)"
                    value={maxQuantityPerProduct}
                    onInput={(e) => setMaxQuantityPerProduct(e.target.value)}
                    details="Limit how many times any single product can be added into the box."
                  ></s-number-field>
                </s-grid-item>
              </s-grid>
            </s-stack>
          </s-section>

          {/* Section 3: 3. Discount Options */}
          <s-section heading="3. Discount Options">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Define tiered savings unlocked as customers add more items to their box.
              </s-paragraph>

              <s-box borderRadius="base" border="base" background="base">
                {tiers.map((tier, idx) => {
                  const isExpanded = Boolean(expandedIndices[idx]);
                  const discLabel = tier.discountType === "PERCENTAGE"
                    ? `${tier.discountValue}% off`
                    : `${formatCurrency(tier.discountValue, shopCurrency)} off`;

                  return (
                    <s-box key={idx}>
                      {idx > 0 && <s-divider color="strong" />}

                      {/* Header Row */}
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
                            <s-badge tone="info">{tier.items} items</s-badge>
                            <s-text tone="subdued" size="small">
                              • {discLabel}
                            </s-text>
                            {tier.label && (
                              <s-text tone="subdued" size="small">
                                [{tier.label}]
                              </s-text>
                            )}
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

                      {/* Collapsible Content */}
                      <s-box
                        padding="base"
                        paddingBlockStart="none"
                        display={isExpanded ? "auto" : "none"}
                      >
                        <s-box paddingBlockStart="small">
                          <s-box padding="base" background="subdued" borderRadius="base">
                            <s-stack gap="base">
                              {/* Row 1: Items required, Discount type, Value */}
                              <s-grid gridTemplateColumns="1fr 1fr 1fr" gap="base">
                                <s-number-field
                                  label="Items required"
                                  min={String(minItems)}
                                  max={String(maxItems)}
                                  step="1"
                                  value={String(tier.items || minItems)}
                                  onInput={(e) => handleUpdateTier(idx, "items", parseInt(e.target.value, 10) || minItems)}
                                  details={`Must be between ${minItems} and ${maxItems}`}
                                ></s-number-field>

                                <s-select
                                  label="Discount type"
                                  value={tier.discountType || "PERCENTAGE"}
                                  onChange={(e) => handleUpdateTier(idx, "discountType", e.target.value)}
                                >
                                  <s-option value="PERCENTAGE">% discount</s-option>
                                  <s-option value="FIXED_AMOUNT">Fixed amount discount</s-option>
                                </s-select>

                                <s-number-field
                                  label="Discount value"
                                  min="0"
                                  max={tier.discountType === "PERCENTAGE" ? "100" : undefined}
                                  step="1"
                                  prefix={tier.discountType === "FIXED_AMOUNT" ? currencySymbol : undefined}
                                  suffix={tier.discountType === "PERCENTAGE" ? "%" : undefined}
                                  value={String(tier.discountValue ?? 0)}
                                  onInput={(e) => handleUpdateTier(idx, "discountValue", parseFloat(e.target.value) || 0)}
                                ></s-number-field>
                              </s-grid>

                              {/* Row 2: Tier label */}
                              <s-grid gridTemplateColumns="1fr" gap="base">
                                <s-text-field
                                  label="Tier label"
                                  placeholder={`Pick ${tier.items}, save ${tier.discountValue}%`}
                                  value={tier.label || ""}
                                  maxLength={40}
                                  onInput={(e) => handleUpdateTier(idx, "label", e.target.value.slice(0, 40))}
                                  details="Badge or callout shown to customers in the bundle widget."
                                ></s-text-field>
                              </s-grid>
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

          {/* Section 4: 4. Widget Display & Targeting */}
          <s-section heading="4. Widget Display & Targeting">
            <s-stack gap="base">
              <s-paragraph tone="subdued">
                Choose where customers will see and interact with this mix & match bundle builder.
              </s-paragraph>

              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    padding: "12px",
                    borderRadius: "8px",
                    border: `1.5px solid ${displayMode === "SPECIFIC_PRODUCTS" ? "#111827" : "#e5e7eb"}`,
                    background: displayMode === "SPECIFIC_PRODUCTS" ? "#f9fafb" : "#ffffff",
                  }}
                >
                  <input
                    id="display-mode-specific"
                    type="radio"
                    name="displayModeRadio"
                    checked={displayMode === "SPECIFIC_PRODUCTS"}
                    onChange={() => handleDisplayModeChange("SPECIFIC_PRODUCTS")}
                    style={{ marginTop: "3px", accentColor: "#111827", cursor: "pointer" }}
                  />
                  <div>
                    <label
                      htmlFor="display-mode-specific"
                      style={{ display: "block", fontWeight: 600, fontSize: "14px", color: "#111827", cursor: "pointer" }}
                    >
                      Specific product page(s) (Anchor product)
                    </label>
                    <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
                      Display the bundle widget on dedicated anchor product pages (e.g. &ldquo;Build Your Box&rdquo; bundle product).
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-start",
                    gap: "10px",
                    padding: "12px",
                    borderRadius: "8px",
                    border: `1.5px solid ${displayMode === "ALL_ELIGIBLE" ? "#111827" : "#e5e7eb"}`,
                    background: displayMode === "ALL_ELIGIBLE" ? "#f9fafb" : "#ffffff",
                  }}
                >
                  <input
                    id="display-mode-all-eligible"
                    type="radio"
                    name="displayModeRadio"
                    checked={displayMode === "ALL_ELIGIBLE"}
                    onChange={() => handleDisplayModeChange("ALL_ELIGIBLE")}
                    style={{ marginTop: "3px", accentColor: "#111827", cursor: "pointer" }}
                  />
                  <div>
                    <label
                      htmlFor="display-mode-all-eligible"
                      style={{ display: "block", fontWeight: 600, fontSize: "14px", color: "#111827", cursor: "pointer" }}
                    >
                      All eligible product pages
                    </label>
                    <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
                      Display the bundle builder on every product page included in the eligible product pool.
                    </div>
                  </div>
                </div>
              </div>

              {displayMode === "SPECIFIC_PRODUCTS" && (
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
                      {targetProducts.length} Anchor Product(s) selected
                    </s-text>
                    <s-button type="button" variant="primary" onClick={handleOpenAnchorProductPicker}>
                      Browse Anchor Products
                    </s-button>
                  </s-stack>

                  {targetProducts.length > 0 ? (
                    <s-box>
                      {targetProducts.map((p, idx) => (
                        <div key={p.id}>
                          {idx > 0 && <s-divider />}
                          <s-box padding="small-300">
                            <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                              <s-stack direction="inline" gap="base" alignItems="center">
                                {p.image ? (
                                  <s-thumbnail
                                    id={`anchor-${idx}`}
                                    src={p.image}
                                    alt={p.title}
                                    size="small"
                                  />
                                ) : (
                                  <s-thumbnail
                                    id={`anchor-${idx}`}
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

                              <s-button
                                type="button"
                                variant="primary"
                                tone="critical"
                                icon="delete"
                                accessibilityLabel={`Remove ${p.title}`}
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  handleRemoveAnchorProduct(p.id);
                                }}
                              />
                            </s-stack>
                          </s-box>
                        </div>
                      ))}
                    </s-box>
                  ) : (
                    <s-paragraph tone="subdued">
                      No anchor products selected yet. Please select at least one anchor product to display the widget.
                    </s-paragraph>
                  )}
                </s-stack>
              )}
            </s-stack>
          </s-section>

          {/* Section 5: 5. Active dates */}
          <OfferScheduleSection
            heading="5. Active dates"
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

          {/* Section 6: 6. Combinations */}
          <s-section heading="6. Combinations">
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
        {isEdit && (
          <s-badge slot="supplemental" tone={statusBadgeTone}>
            {offer.computedStatus}
          </s-badge>
        )}
        <s-stack gap="base">
          <s-stack gap="tight">
            <s-text weight="bold">Offer title</s-text>
            <s-paragraph tone={title.trim() ? "default" : "subdued"}>
              {title.trim() || "No title set"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Box capacity</s-text>
            <s-paragraph tone="subdued">
              • Min {minItems} - Max {maxItems} items
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Max discount</s-text>
            <s-paragraph tone="subdued">
              • {maxDiscountPct > 0 ? `${maxDiscountPct}% off (highest tier)` : "No discount configured"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Eligible pool</s-text>
            {applyTo === "COLLECTIONS" ? (
              eligibleCollections.length > 0 ? (
                <s-paragraph tone="subdued">
                  • {eligibleCollections.length} collection(s): {eligibleCollections.map((c) => c.title).join(", ")}
                </s-paragraph>
              ) : (
                <s-paragraph tone="subdued">• No collections selected</s-paragraph>
              )
            ) : eligibleProducts.length > 0 ? (
              <>
                {eligibleProducts.slice(0, 3).map((p) => (
                  <s-paragraph key={p.id} tone="subdued">
                    • {p.title}
                  </s-paragraph>
                ))}
                {eligibleProducts.length > 3 && (
                  <s-paragraph tone="subdued">
                    • +{eligibleProducts.length - 3} more product(s)
                  </s-paragraph>
                )}
              </>
            ) : (
              <s-paragraph tone="subdued">• No products selected</s-paragraph>
            )}
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Display targeting</s-text>
            <s-paragraph tone="subdued">
              {displayMode === "SPECIFIC_PRODUCTS"
                ? `• Specific: ${targetProducts.length} anchor product(s)`
                : "• All eligible product pages"}
            </s-paragraph>
          </s-stack>

          <s-stack gap="tight">
            <s-text weight="bold">Configured options</s-text>
            {tiers.length > 0 ? (
              tiers.map((t, i) => {
                const discLabel = t.discountType === "PERCENTAGE"
                  ? `${t.discountValue}% off`
                  : `${formatCurrency(t.discountValue, shopCurrency)} off`;
                return (
                  <s-paragraph key={i} tone="subdued">
                    • Pick {t.items}: {discLabel} {t.label ? `[${t.label}]` : ""}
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
              Customers build a bundle by selecting between {minItems} and {maxItems} items. When checkout requirements are met, the bundle discount applies automatically.
            </s-paragraph>
          </s-stack>
        </s-stack>
      </s-section>

      {/* Right side Sidebar: Live Widget Preview */}
      <MixMatchWidgetPreview
        title={title}
        widgetTitle={widgetTitle}
        widgetSubtitle={widgetSubtitle}
        minItems={minItems}
        maxItems={maxItems}
        allowDuplicates={true}
        tiers={tiers}
        eligibleProducts={applyTo === "PRODUCTS" ? eligibleProducts : []}
        eligibleCollections={applyTo === "COLLECTIONS" ? eligibleCollections : []}
        targetProducts={targetProducts}
        displayMode={displayMode}
        shopDomain={shop}
        shopCurrency={shopCurrency}
        widgetSettings={widgetSettings}
      />

      {/* Performance & Usage Analytics */}
      {isEdit && <s-section slot="aside" heading="Performance">
        <s-stack gap="base">
          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
            <s-text tone="subdued">Times used</s-text>
            <s-text weight="bold">{offer?.usageCount || 0} times</s-text>
          </s-stack>
          <s-divider />
          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
            <s-text tone="subdued">Total sales</s-text>
            <s-text weight="bold">{formatCurrency(offer?.totalRevenue || 0, shopCurrency)}</s-text>
          </s-stack>
          <s-divider />
          <s-stack direction="inline" justifyContent="space-between" alignItems="center">
            <s-text tone="subdued">Total discount</s-text>
            <s-text weight="bold">{formatCurrency(offer?.totalDiscountAmount || 0, shopCurrency)}</s-text>
          </s-stack>
        </s-stack>
      </s-section>}
    </s-page>
  );
}
