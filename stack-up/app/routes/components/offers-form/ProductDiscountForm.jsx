/* eslint-disable react/prop-types */
import { useState, useMemo, useEffect } from "react";
import { useActionData, useNavigation, useSubmit } from "react-router";
import { useAppBridge, SaveBar } from "@shopify/app-bridge-react";
import {
  getShopTodayDate,
  formatTime12h,
  generateTimeOptions,
} from "../../../utils/timezone";
import { getProductDiscountConflictBanner } from "../../../utils/productDiscountConstants";
import OfferScheduleSection from "../time-schedule/OfferScheduleSection";
import ProductDiscountWidgetPreview from "../Preview/ProductDiscountWidgetPreview";
import { formatMoney } from "../../../utils/currency";

function SelectedResourceList({
  items,
  countLabel,
  buttonLabel,
  buttonVariant = "primary",
  emptyText,
  showPrice = false,
  shopCurrency = "USD",
  onBrowse,
  onRemove,
}) {
  return (
    <s-stack gap="base">
      <s-stack
        background="subdued"
        padding="small"
        borderRadius="base"
        direction="inline"
        justifyContent="space-between"
        alignItems="center"
      >
        <s-text weight="bold">{countLabel}</s-text>
        <s-button type="button" variant={buttonVariant} onClick={onBrowse}>
          {buttonLabel}
        </s-button>
      </s-stack>
      {items.length > 0 ? (
        <s-box>
          {items.map((item, idx) => (
            <div key={item.id}>
              {idx > 0 && <s-divider />}
              <s-box padding="small-300">
                <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                  <s-stack direction="inline" gap="base" alignItems="center">
                    <s-thumbnail src={item.image || undefined} alt={item.title} size="small" />
                    <s-stack gap="extra-tight">
                      <s-text weight="semibold">{item.title}</s-text>
                      {showPrice && item.price && (
                        <s-text tone="subdued" size="small">{formatMoney(item.price, shopCurrency)}</s-text>
                      )}
                    </s-stack>
                  </s-stack>
                  <s-button
                    type="button"
                    variant="primary"
                    tone="critical"
                    icon="delete"
                    accessibilityLabel={`Remove ${item.title}`}
                    onClick={() => onRemove(item.id)}
                  />
                </s-stack>
              </s-box>
            </div>
          ))}
        </s-box>
      ) : (
        emptyText && <s-paragraph tone="subdued">{emptyText}</s-paragraph>
      )}
    </s-stack>
  );
}

/**
 * Shared Create & Edit form for Product / Flash Sale Discount offers.
 */
export default function ProductDiscountForm({
  mode = "create",
  offer = null,
  shopTimezone,
  timezoneAbbr,
  shopCurrency,
  shopDomain = "",
  widgetSettings = null,
  nextOfferNumber = 1,
  isFunctionDeployed = true,
  conflictData = null,
}) {
  const isEdit = mode === "edit";
  const saveBarId = isEdit ? "edit-product-discount-save-bar" : "create-product-discount-save-bar";

  const actionData = useActionData();
  const navigation = useNavigation();
  const submit = useSubmit();
  const shopify = useAppBridge();

  const [isSaving, setIsSaving] = useState(false);
  const [submittingIntent, setSubmittingIntent] = useState(null);
  const isRedirecting = isEdit
    ? navigation.state === "loading" && !navigation.location?.pathname?.includes("/edit/")
    : navigation.state === "loading" &&
    navigation.location?.pathname !== "/app/offers/product-discount/create";

  const isSubmitting =
    (isSaving ||
      navigation.state === "submitting" ||
      (navigation.state === "loading" && navigation.formMethod?.toLowerCase() === "post")) &&
    !isRedirecting;

  const todayStr = getShopTodayDate(shopTimezone);
  const timeOptions = useMemo(() => generateTimeOptions(), []);

  const initial = useMemo(() => {
    if (isEdit && offer) {
      return {
        title: offer.title,
        discountType: offer.discountType,
        discountValue: String(offer.discountValue),
        applyTo: offer.applyTo,
        products: offer.products,
        collections: offer.collections,
        excludedProductIds: offer.excludedProductIds,
        startsAtDate: offer.startsAtDate,
        startsAtTime: offer.startsAtTime,
        hasEndDate: offer.hasEndDate,
        endsAtDate: offer.endsAtDate,
        endsAtTime: offer.endsAtTime,
        showAnnouncementBar: offer.showAnnouncementBar,
        announcementText: offer.announcementText,
        announcementPages: offer.announcementPages,
        status: offer.status,
      };
    }
    return {
      title: "",
      discountType: "PERCENTAGE",
      discountValue: "20",
      applyTo: conflictData?.anyProductDiscountOffer ? "PRODUCTS" : "ALL",
      products: [],
      collections: [],
      excludedProductIds: [],
      startsAtDate: todayStr,
      startsAtTime: "00:00:00",
      hasEndDate: false,
      endsAtDate: todayStr,
      endsAtTime: "23:59:59",
      showAnnouncementBar: true,
      announcementText: "🔥 Flash Sale: Save {discount} today!",
      announcementPages: "ALL",
      status: "ACTIVE",
    };
  }, [isEdit, offer, nextOfferNumber, conflictData, todayStr]);

  const [title, setTitle] = useState(initial.title);
  const [discountType, setDiscountType] = useState(initial.discountType);
  const [discountValue, setDiscountValue] = useState(initial.discountValue);
  const [applyTo, setApplyTo] = useState(initial.applyTo);
  const [selectedProducts, setSelectedProducts] = useState(initial.products);
  const [selectedCollections, setSelectedCollections] = useState(initial.collections);
  const [excludedProducts, setExcludedProducts] = useState(initial.excludedProductIds);

  const [startsAtDate, setStartsAtDate] = useState(initial.startsAtDate);
  const [startsAtTime, setStartsAtTime] = useState(initial.startsAtTime);
  const [hasEndDate, setHasEndDate] = useState(initial.hasEndDate);
  const [endsAtDate, setEndsAtDate] = useState(initial.endsAtDate);
  const [endsAtTime, setEndsAtTime] = useState(initial.endsAtTime);

  const [showAnnouncementBar, setShowAnnouncementBar] = useState(initial.showAnnouncementBar);
  const [announcementText, setAnnouncementText] = useState(initial.announcementText);
  const [announcementPages, setAnnouncementPages] = useState(initial.announcementPages);

  const [status, setStatus] = useState(initial.status);
  const [clientError, setClientError] = useState("");

  useEffect(() => {
    if (!isEdit || !offer) return;
    setTitle(offer.title);
    setDiscountType(offer.discountType);
    setDiscountValue(String(offer.discountValue));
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
  }, [isEdit, offer]);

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

  const isDirty = useMemo(() => {
    return (
      (isEdit ? title : title.trim()) !== initial.title ||
      discountType !== initial.discountType ||
      String(discountValue) !== String(initial.discountValue) ||
      applyTo !== initial.applyTo ||
      JSON.stringify(selectedProducts) !== JSON.stringify(initial.products) ||
      JSON.stringify(selectedCollections) !== JSON.stringify(initial.collections) ||
      JSON.stringify(excludedProducts) !== JSON.stringify(initial.excludedProductIds) ||
      startsAtDate !== initial.startsAtDate ||
      startsAtTime !== initial.startsAtTime ||
      hasEndDate !== initial.hasEndDate ||
      (isEdit ? endsAtDate !== initial.endsAtDate : false) ||
      (isEdit ? endsAtTime !== initial.endsAtTime : false) ||
      showAnnouncementBar !== initial.showAnnouncementBar ||
      announcementText !== initial.announcementText ||
      announcementPages !== initial.announcementPages ||
      status !== initial.status
    );
  }, [
    isEdit,
    title,
    discountType,
    discountValue,
    applyTo,
    selectedProducts,
    selectedCollections,
    excludedProducts,
    startsAtDate,
    startsAtTime,
    hasEndDate,
    endsAtDate,
    endsAtTime,
    showAnnouncementBar,
    announcementText,
    announcementPages,
    status,
    initial,
  ]);

  const showSaveBar =
    (isDirty || (isSubmitting && submittingIntent === "save")) && !isRedirecting;

  useEffect(() => {
    if (isRedirecting) {
      setIsSaving(false);
      setSubmittingIntent(null);
      shopify.saveBar?.hide(saveBarId);
      shopify.modal?.hide?.("deactivate-offer-modal");
      shopify.modal?.hide?.("delete-offer-modal");
      document.getElementById("deactivate-offer-modal")?.hideOverlay?.();
      document.getElementById("delete-offer-modal")?.hideOverlay?.();
    }
  }, [isRedirecting, shopify, saveBarId]);

  useEffect(() => {
    if (actionData?.success) {
      setIsSaving(false);
      setSubmittingIntent(null);
      shopify.saveBar?.hide(saveBarId);
      shopify.modal?.hide?.("deactivate-offer-modal");
      shopify.modal?.hide?.("delete-offer-modal");
      document.getElementById("deactivate-offer-modal")?.hideOverlay?.();
      document.getElementById("delete-offer-modal")?.hideOverlay?.();
      if (actionData.toggledStatus) {
        setStatus(actionData.toggledStatus);
        shopify.toast.show(
          actionData.toggledStatus === "ACTIVE"
            ? "Offer activated successfully!"
            : "Offer deactivated successfully!"
        );
      } else {
        shopify.toast.show("Product Discount updated!");
      }
    } else if (actionData?.error) {
      setIsSaving(false);
      setSubmittingIntent(null);
      shopify.toast.show(actionData.error, { isError: true });
    }
  }, [actionData, shopify, saveBarId]);

  const handleDiscard = () => {
    setTitle(initial.title);
    setDiscountType(initial.discountType);
    setDiscountValue(initial.discountValue);
    setApplyTo(initial.applyTo);
    setSelectedProducts(initial.products);
    setSelectedCollections(initial.collections);
    setExcludedProducts(initial.excludedProductIds);
    setStartsAtDate(initial.startsAtDate);
    setStartsAtTime(initial.startsAtTime);
    setHasEndDate(initial.hasEndDate);
    setEndsAtDate(initial.endsAtDate);
    setEndsAtTime(initial.endsAtTime);
    setShowAnnouncementBar(initial.showAnnouncementBar);
    setAnnouncementText(initial.announcementText);
    setAnnouncementPages(initial.announcementPages);
    setStatus(initial.status);
    setClientError("");
    shopify.saveBar?.hide(saveBarId);
  };

  const handlePickProducts = async (target) => {
    try {
      const currentList = target === "exclude" ? excludedProducts : selectedProducts;
      const picked = await shopify.resourcePicker({
        type: "product",
        multiple: true,
        selectionIds: currentList.map((p) => ({ id: p.id })),
      });
      if (picked) {
        const mapped = picked.map((p) => ({
          id: p.id,
          title: p.title,
          handle: p.handle,
          image: p.images?.[0]?.originalSrc || "",
          price: p.variants?.[0]?.price ? String(p.variants[0].price) : "",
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
    setSubmittingIntent("save");
    const fd = new FormData();
    fd.append("title", title.trim());
    fd.append("discountType", discountType);
    fd.append("discountValue", String(val));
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
    setSubmittingIntent("toggleStatus");
    const fd = new FormData();
    fd.append("intent", "toggleStatus");
    submit(fd, { method: "post" });
  };

  const handleDelete = () => {
    setIsSaving(true);
    setSubmittingIntent("delete");
    const fd = new FormData();
    fd.append("intent", "delete");
    submit(fd, { method: "post" });
  };

  const discountLabel =
    discountType === "PERCENTAGE"
      ? `${discountValue || 0}% OFF`
      : `${shopCurrency} ${discountValue || 0} OFF each`;

  return (
    <s-page heading={isEdit ? `Edit: ${offer?.title || ""}` : "Create Product Discount Offer"}>
      <s-link slot="breadcrumb-actions" href="/app/offers">
        All Discounts
      </s-link>

      {isEdit && (
        <>
          <s-button
            slot="secondary-actions"
            commandFor="offer-actions"
            disabled={isSubmitting ? "true" : undefined}
          >
            More actions
          </s-button>

          <s-menu
            id="offer-actions"
            accessibilityLabel="Offer actions"
          >
            {status === "DEACTIVATED" || status === "EXPIRED" ? (
              <s-button
                onClick={handleToggleStatus}
                loading={isSubmitting && submittingIntent === "toggleStatus" ? "true" : undefined}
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

          {/* Deactivate Confirmation Modal */}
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
              onClick={handleToggleStatus}
              loading={isSubmitting && submittingIntent === "toggleStatus" ? "true" : undefined}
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
              onClick={handleDelete}
              loading={isSubmitting && submittingIntent === "delete" ? "true" : undefined}
              disabled={isSubmitting ? "true" : undefined}
            >
              Delete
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
          {!isEdit && !isFunctionDeployed && (
            <s-banner tone="warning" heading="Checkout discounts aren't ready yet">
              <s-paragraph>
                Automatic discounts need to be synced before this offer can apply at checkout. Go to Settings and click Sync discounts.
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
            <s-banner tone="critical" heading="Please fix the following">
              <s-paragraph>{clientError || actionData?.error}</s-paragraph>
            </s-banner>
          )}

          {/* 1. Offer Title & Discount Value */}
          <s-section heading="Offer details">
            <s-grid gridTemplateColumns="repeat(10, 1fr)" gap="small">
              <s-grid-item gridColumn="span 10">
                <s-text-field
                  label="Offer name (shown at checkout)"
                  placeholder="e.g. FLASH SALE 20% OFF"
                  value={title}
                  maxLength={60}
                  onInput={(e) => setTitle(e.target.value.toUpperCase().slice(0, 60))}
                  details={`Shown in UPPERCASE at checkout (${title.length}/60).`}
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
                  label={
                    discountType === "PERCENTAGE"
                      ? "Discount (%)"
                      : `Discount (${shopCurrency} per item)`
                  }
                  type="number"
                  value={discountValue}
                  onInput={(e) => setDiscountValue(e.target.value)}
                />
              </s-grid-item>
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
                <SelectedResourceList
                  items={selectedProducts}
                  countLabel={`${selectedProducts.length} Product(s) selected`}
                  buttonLabel="Browse Products"
                  emptyText='No products selected yet. Click "Browse Products" to pick items.'
                  showPrice
                  shopCurrency={shopCurrency}
                  onBrowse={() => handlePickProducts("include")}
                  onRemove={(id) =>
                    setSelectedProducts((prev) => prev.filter((x) => x.id !== id))
                  }
                />
              )}

              {applyTo === "COLLECTIONS" && (
                <SelectedResourceList
                  items={selectedCollections}
                  countLabel={`${selectedCollections.length} Collection(s) selected`}
                  buttonLabel="Browse Collections"
                  emptyText='No collections selected yet. Click "Browse Collections" to pick collections.'
                  onBrowse={handlePickCollections}
                  onRemove={(id) =>
                    setSelectedCollections((prev) => prev.filter((x) => x.id !== id))
                  }
                />
              )}

              <SelectedResourceList
                items={excludedProducts}
                countLabel={`${excludedProducts.length} Excluded product(s)`}
                buttonLabel="Select Exclusions"
                buttonVariant="secondary"
                showPrice
                shopCurrency={shopCurrency}
                onBrowse={() => handlePickProducts("exclude")}
                onRemove={(id) =>
                  setExcludedProducts((prev) => prev.filter((x) => x.id !== id))
                }
              />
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
                    maxLength={120}
                    onInput={(e) => setAnnouncementText(e.target.value.slice(0, 120))}
                    details={`Use {discount} to auto-insert the discount value (${announcementText.length}/120).`}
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
          <OfferScheduleSection
            shopTimezone={shopTimezone}
            timezoneAbbr={timezoneAbbr}
            todayStr={todayStr}
            minStartDate={isEdit ? undefined : todayStr}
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

          {/* 5. Status */}
          <s-section heading="Status">
            <s-select
              label={isEdit ? "Status" : "Offer Status"}
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <s-option value="ACTIVE">Active</s-option>
              <s-option value="DEACTIVATED">Draft / Deactivated</s-option>
            </s-select>
          </s-section>
        </s-stack>
      </form>

      {/* Right Sidebar: Summary */}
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

      {/* Right Sidebar: Live Widget Preview */}
      <ProductDiscountWidgetPreview
        discountType={discountType}
        discountValue={discountValue}
        applyTo={applyTo}
        selectedProducts={selectedProducts}
        selectedCollections={selectedCollections}
        showAnnouncementBar={showAnnouncementBar}
        announcementText={announcementText}
        hasEndDate={hasEndDate}
        shopDomain={shopDomain}
        shopCurrency={shopCurrency}
        widgetSettings={widgetSettings}
        asSection={true}
      />
    </s-page>
  );
}

