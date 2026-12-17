/* eslint-disable react/prop-types */
import { useMemo } from "react";
import { useSearchParams, useNavigation } from "react-router";

const PAGE_SIZE = 10;

export default function OffersTable({ offersData = [], currencySymbol = "$" }) {
    const [searchParams, setSearchParams] = useSearchParams();
    const navigation = useNavigation();
    const isLoading = navigation.state === "loading";

    const searchQuery = searchParams.get("oq") || "";
    const typeFilter = searchParams.get("otype") || "ALL";
    const sortBy = searchParams.get("osort") || "orders_desc";
    const parsedPage = parseInt(searchParams.get("opage") || "1", 10);
    const currentPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

    const updateOfferParams = (updates) => {
        const next = new URLSearchParams(searchParams);
        for (const [key, value] of Object.entries(updates)) {
            if (
                value === undefined ||
                value === null ||
                value === "" ||
                (key === "otype" && value === "ALL") ||
                (key === "osort" && value === "orders_desc") ||
                (key === "opage" && Number(value) <= 1)
            ) {
                next.delete(key);
            } else {
                next.set(key, String(value));
            }
        }
        setSearchParams(next, { replace: true, preventScrollReset: true });
    };

    // Filtered & sorted offers
    const filteredOffers = useMemo(() => {
        const query = searchQuery.toLowerCase().trim();
        return offersData
            .filter((o) => {
                const matchesQuery =
                    !query ||
                    (o.title && o.title.toLowerCase().includes(query)) ||
                    (o.numericId && String(o.numericId).includes(query));
                const matchesType =
                    typeFilter === "ALL" || o.discountType === typeFilter;
                return matchesQuery && matchesType;
            })
            .sort((a, b) => {
                switch (sortBy) {
                    case "orders_desc":
                        return (Number(b.totalOrders) || 0) - (Number(a.totalOrders) || 0);
                    case "orders_asc":
                        return (Number(a.totalOrders) || 0) - (Number(b.totalOrders) || 0);
                    case "sales_desc":
                        return (Number(b.totalSale) || 0) - (Number(a.totalSale) || 0);
                    case "sales_asc":
                        return (Number(a.totalSale) || 0) - (Number(b.totalSale) || 0);
                    case "views_desc":
                        return (Number(b.bundleViews) || 0) - (Number(a.bundleViews) || 0);
                    case "views_asc":
                        return (Number(a.bundleViews) || 0) - (Number(b.bundleViews) || 0);
                    case "clicks_desc":
                        return (Number(b.cartClicks) || 0) - (Number(a.cartClicks) || 0);
                    case "clicks_asc":
                        return (Number(a.cartClicks) || 0) - (Number(b.cartClicks) || 0);
                    case "title_asc":
                        return (a.title || "").localeCompare(b.title || "");
                    case "title_desc":
                        return (b.title || "").localeCompare(a.title || "");
                    case "newest":
                        return (Number(b.numericId) || 0) - (Number(a.numericId) || 0);
                    case "oldest":
                        return (Number(a.numericId) || 0) - (Number(b.numericId) || 0);
                    default:
                        return (Number(b.totalOrders) || 0) - (Number(a.totalOrders) || 0);
                }
            });
    }, [offersData, searchQuery, typeFilter, sortBy]);

    const totalFilteredOffers = filteredOffers.length;
    const totalPages = Math.max(1, Math.ceil(totalFilteredOffers / PAGE_SIZE));
    const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

    const paginatedOffers = useMemo(() => {
        const start = (safeCurrentPage - 1) * PAGE_SIZE;
        return filteredOffers.slice(start, start + PAGE_SIZE);
    }, [filteredOffers, safeCurrentPage]);

    const isFilteredOrSorted =
        searchQuery.trim() !== "" || typeFilter !== "ALL" || sortBy !== "orders_desc";

    const handleSearchChange = (val) => {
        updateOfferParams({ oq: val, opage: 1 });
    };

    const handleTypeChange = (val) => {
        updateOfferParams({ otype: val, opage: 1 });
    };

    const handleSortChange = (val) => {
        updateOfferParams({ osort: val, opage: 1 });
    };

    const handleClearFilters = () => {
        updateOfferParams({ oq: "", otype: "ALL", osort: "orders_desc", opage: 1 });
    };

    const toggleColumnSort = (column) => {
        let nextSort = sortBy;
        if (column === "orders") {
            nextSort = sortBy === "orders_desc" ? "orders_asc" : "orders_desc";
        } else if (column === "sales") {
            nextSort = sortBy === "sales_desc" ? "sales_asc" : "sales_desc";
        } else if (column === "views") {
            nextSort = sortBy === "views_desc" ? "views_asc" : "views_desc";
        } else if (column === "clicks") {
            nextSort = sortBy === "clicks_desc" ? "clicks_asc" : "clicks_desc";
        } else if (column === "title") {
            nextSort = sortBy === "title_asc" ? "title_desc" : "title_asc";
        } else if (column === "id") {
            nextSort = sortBy === "newest" ? "oldest" : "newest";
        }
        updateOfferParams({ osort: nextSort, opage: 1 });
    };

    return (
        <s-section heading="Top Selling Offers" padding="none">
            <s-table>
                {/* Search & Filter Toolbar in slot="filters" */}
                <s-grid
                    slot="filters"
                    gridTemplateColumns="@container (inline-size <= 760px) 1fr, 1fr 160px auto auto"
                    gap="small-200"
                    alignItems="center"
                    padding="small-400"
                >
                    <s-search-field
                        placeholder="Filter offers by title or ID..."
                        value={searchQuery}
                        onInput={(e) => handleSearchChange(e.target.value)}
                    />

                    <s-select
                        value={typeFilter}
                        disabled={isLoading ? true : undefined}
                        onChange={(e) => handleTypeChange(e.target.value)}
                    >
                        <s-option value="ALL">All Types</s-option>
                        <s-option value="Frequently Bought">Frequently Bought</s-option>
                        <s-option value="Product Add-ons">Product Add-ons</s-option>
                        <s-option value="Volume Discount">Volume Discount</s-option>
                        <s-option value="BOGO & Buy X Get Y">BOGO & Buy X Get Y</s-option>
                        <s-option value="Cart Goal">Cart Goal</s-option>
                        <s-option value="Mix & Match">Mix & Match</s-option>
                        <s-option value="Product Discount">Product Discount</s-option>
                    </s-select>

                    <s-box>
                        <s-button
                            icon="sort"
                            variant="secondary"
                            accessibilityLabel="Sort offers"
                            interestFor="sort-offers-tooltip"
                            commandFor="sort-offers-popover"
                            disabled={isLoading ? true : undefined}
                        />
                        <s-tooltip id="sort-offers-tooltip">Sort</s-tooltip>
                        <s-popover id="sort-offers-popover">
                            <s-box padding="small">
                                <s-choice-list
                                    label="Sort by"
                                    name="sort-by"
                                    onChange={(e) => {
                                        const val = (e.target.values && e.target.values[0]) || e.target.value;
                                        if (val) handleSortChange(val);
                                    }}
                                >
                                    <s-choice
                                        value="orders_desc"
                                        selected={sortBy === "orders_desc" ? true : undefined}
                                        onClick={() => handleSortChange("orders_desc")}
                                    >
                                        Total Orders (high to low)
                                    </s-choice>
                                    <s-choice
                                        value="orders_asc"
                                        selected={sortBy === "orders_asc" ? true : undefined}
                                        onClick={() => handleSortChange("orders_asc")}
                                    >
                                        Total Orders (low to high)
                                    </s-choice>
                                    <s-choice
                                        value="sales_desc"
                                        selected={sortBy === "sales_desc" ? true : undefined}
                                        onClick={() => handleSortChange("sales_desc")}
                                    >
                                        Total Sales (high to low)
                                    </s-choice>
                                    <s-choice
                                        value="sales_asc"
                                        selected={sortBy === "sales_asc" ? true : undefined}
                                        onClick={() => handleSortChange("sales_asc")}
                                    >
                                        Total Sales (low to high)
                                    </s-choice>
                                    <s-choice
                                        value="title_asc"
                                        selected={sortBy === "title_asc" ? true : undefined}
                                        onClick={() => handleSortChange("title_asc")}
                                    >
                                        Offer Title (A–Z)
                                    </s-choice>
                                    <s-choice
                                        value="title_desc"
                                        selected={sortBy === "title_desc" ? true : undefined}
                                        onClick={() => handleSortChange("title_desc")}
                                    >
                                        Offer Title (Z–A)
                                    </s-choice>
                                    <s-choice
                                        value="newest"
                                        selected={sortBy === "newest" ? true : undefined}
                                        onClick={() => handleSortChange("newest")}
                                    >
                                        Offer ID (newest first)
                                    </s-choice>
                                    <s-choice
                                        value="oldest"
                                        selected={sortBy === "oldest" ? true : undefined}
                                        onClick={() => handleSortChange("oldest")}
                                    >
                                        Offer ID (oldest first)
                                    </s-choice>
                                </s-choice-list>
                            </s-box>
                        </s-popover>
                    </s-box>

                    <s-box>
                        <s-button
                            variant={isFilteredOrSorted ? "primary" : "secondary"}
                            // loading={isLoading ? true : undefined}
                            disabled={(!isFilteredOrSorted || isLoading) ? true : undefined}
                            onClick={isFilteredOrSorted && !isLoading ? handleClearFilters : undefined}
                            accessibilityLabel="Clear filters"
                            icon="eraser"
                        />
                    </s-box>
                </s-grid>

                {/* Offers Table */}
                <s-table-header-row>
                    <s-table-header>No</s-table-header>
                    <s-table-header>
                        <s-clickable onClick={() => toggleColumnSort("id")}>
                            <s-stack direction="inline" gap="small-400" alignItems="center">
                                <s-text weight={sortBy === "newest" || sortBy === "oldest" ? "bold" : "regular"}>
                                    Offer Id
                                </s-text>
                                {sortBy === "newest" && <s-icon type="caret-down" size="small" />}
                                {sortBy === "oldest" && <s-icon type="caret-up" size="small" />}
                            </s-stack>
                        </s-clickable>
                    </s-table-header>
                    <s-table-header>
                        <s-clickable onClick={() => toggleColumnSort("title")}>
                            <s-stack direction="inline" gap="small-400" alignItems="center">
                                <s-text weight={sortBy === "title_asc" || sortBy === "title_desc" ? "bold" : "regular"}>
                                    Offer Title
                                </s-text>
                                {sortBy === "title_asc" && <s-icon type="caret-up" size="small" />}
                                {sortBy === "title_desc" && <s-icon type="caret-down" size="small" />}
                            </s-stack>
                        </s-clickable>
                    </s-table-header>
                    <s-table-header>Offer Type</s-table-header>
                    <s-table-header>
                        <s-clickable onClick={() => toggleColumnSort("views")}>
                            <s-stack direction="inline" gap="small-400" alignItems="center">
                                <s-text weight={sortBy === "views_desc" || sortBy === "views_asc" ? "bold" : "regular"}>
                                    Views
                                </s-text>
                                {sortBy === "views_desc" && <s-icon type="caret-down" size="small" />}
                                {sortBy === "views_asc" && <s-icon type="caret-up" size="small" />}
                            </s-stack>
                        </s-clickable>
                    </s-table-header>
                    <s-table-header>
                        <s-clickable onClick={() => toggleColumnSort("clicks")}>
                            <s-stack direction="inline" gap="small-400" alignItems="center">
                                <s-text weight={sortBy === "clicks_desc" || sortBy === "clicks_asc" ? "bold" : "regular"}>
                                    Cart Clicks
                                </s-text>
                                {sortBy === "clicks_desc" && <s-icon type="caret-down" size="small" />}
                                {sortBy === "clicks_asc" && <s-icon type="caret-up" size="small" />}
                            </s-stack>
                        </s-clickable>
                    </s-table-header>
                    <s-table-header>CTR</s-table-header>
                    <s-table-header>
                        <s-clickable onClick={() => toggleColumnSort("orders")}>
                            <s-stack direction="inline" gap="small-400" alignItems="center">
                                <s-text weight={sortBy === "orders_desc" || sortBy === "orders_asc" ? "bold" : "regular"}>
                                    Total Orders
                                </s-text>
                                {sortBy === "orders_desc" && <s-icon type="caret-down" size="small" />}
                                {sortBy === "orders_asc" && <s-icon type="caret-up" size="small" />}
                            </s-stack>
                        </s-clickable>
                    </s-table-header>
                    <s-table-header>
                        <s-clickable onClick={() => toggleColumnSort("sales")}>
                            <s-stack direction="inline" gap="small-400" alignItems="center">
                                <s-text weight={sortBy === "sales_desc" || sortBy === "sales_asc" ? "bold" : "regular"}>
                                    Total Sale
                                </s-text>
                                {sortBy === "sales_desc" && <s-icon type="caret-down" size="small" />}
                                {sortBy === "sales_asc" && <s-icon type="caret-up" size="small" />}
                            </s-stack>
                        </s-clickable>
                    </s-table-header>
                </s-table-header-row>

                <s-table-body>
                    {filteredOffers.length === 0 ? (
                        <s-empty-state
                            heading={
                                isFilteredOrSorted
                                    ? "No offers found"
                                    : "No offers yet"
                            }
                        >
                            <s-box slot="graphic" maxInlineSize="160px">
                                <s-image
                                    aspectRatio="16/10"
                                    src={isFilteredOrSorted ? "/empty-no-results.svg" : "/empty-no-offers.svg"}
                                    alt={isFilteredOrSorted ? "No offers found" : "No offers yet"}
                                />
                            </s-box>
                            <s-text slot="subheading">
                                {isFilteredOrSorted
                                    ? "No matching offers found. Clear your filters to see all offers."
                                    : "Create your first discount offer to start tracking views, clicks, and sales."}
                            </s-text>
                            {isFilteredOrSorted ? (
                                <s-button
                                    slot="primary-action"
                                    variant="primary"
                                    loading={isLoading ? true : undefined}
                                    disabled={isLoading ? true : undefined}
                                    onClick={!isLoading ? handleClearFilters : undefined}
                                    icon="search-list"
                                >
                                    Clear filters
                                </s-button>
                            ) :
                                (
                                    <s-button
                                        slot="primary-action"
                                        variant="primary"
                                        href="/app/offers/type"
                                        icon="discount-add"
                                    >
                                        Create offer
                                    </s-button>
                                )
                            }
                        </s-empty-state>
                    ) : (
                        paginatedOffers.map((offer, index) => {
                            const isMixMatch =
                                offer.discountType === "Mix & Match" || offer.type === "MIX_MATCH";
                            const isProductDiscount =
                                offer.discountType === "Product Discount" || offer.type === "PRODUCT_DISCOUNT";
                            const isBogo =
                                offer.discountType === "BOGO & Buy X Get Y" ||
                                offer.discountType === "BOGO" ||
                                offer.type === "BOGO";
                            const isCartGoal =
                                offer.discountType === "Cart Goal" || offer.type === "CART_GOAL";
                            const isVolume =
                                offer.discountType === "Volume Discount" || offer.type === "VOLUME";
                            const isSelected =
                                offer.discountType === "Product Add Ons" ||
                                offer.discountType === "Product Add-ons" ||
                                offer.discountType === "Selected Products" ||
                                offer.type === "SELECTED";
                            const editUrl =
                                isMixMatch
                                    ? `/app/offers/mix-match/edit/${offer.numericId}`
                                    : isProductDiscount
                                        ? `/app/offers/product-discount/edit/${offer.numericId}`
                                        : isSelected
                                            ? `/app/offers/selected/edit/${offer.numericId}`
                                            : isVolume
                                                ? `/app/offers/volume/edit/${offer.numericId}`
                                                : isBogo
                                                    ? `/app/offers/bogo/edit/${offer.numericId}`
                                                    : isCartGoal
                                                        ? `/app/offers/cart-goal/edit/${offer.numericId}`
                                                        : `/app/offers/paired/edit/${offer.numericId}`;
                            return (
                                <s-table-row key={offer.id}>
                                    <s-table-cell>{(safeCurrentPage - 1) * PAGE_SIZE + index + 1}</s-table-cell>
                                    <s-table-cell>
                                        <s-link href={editUrl}>
                                            <s-text tone="subdued">#{offer.numericId}</s-text>
                                        </s-link>
                                    </s-table-cell>
                                    <s-table-cell>
                                        <s-link href={editUrl}>
                                            <span
                                                title={offer.title}
                                                style={{
                                                    display: "inline-block",
                                                    maxWidth: "220px",
                                                    overflow: "hidden",
                                                    textOverflow: "ellipsis",
                                                    whiteSpace: "nowrap",
                                                    verticalAlign: "bottom",
                                                }}
                                            >
                                                <s-text weight="bold">{offer.title}</s-text>
                                            </span>
                                        </s-link>
                                    </s-table-cell>
                                    <s-table-cell>
                                        {isMixMatch || isBogo || isProductDiscount || isVolume ? (
                                            <span
                                                style={{
                                                    display: "inline-flex",
                                                    alignItems: "center",
                                                    padding: "2px 8px",
                                                    borderRadius: "8px",
                                                    fontSize: "12px",
                                                    fontWeight: 500,
                                                    lineHeight: "16px",
                                                    whiteSpace: "nowrap",
                                                    backgroundColor: isMixMatch
                                                        ? "#a7f3d0"
                                                        : isProductDiscount
                                                            ? "#e0e7ff"
                                                            : isVolume
                                                                ? "#fde5b8"
                                                                : "#e4c7ff",
                                                    color: isMixMatch
                                                        ? "#065f46"
                                                        : isProductDiscount
                                                            ? "#3730a3"
                                                            : isVolume
                                                                ? "#78350f"
                                                                : "#3b0764",
                                                }}
                                            >
                                                {offer.discountType}
                                            </span>
                                        ) : (
                                            <s-badge
                                                tone={
                                                    isCartGoal
                                                        ? "warning"
                                                        : isSelected
                                                            ? "caution"
                                                            : "info"
                                                }
                                            >
                                                {offer.discountType}
                                            </s-badge>
                                        )}
                                    </s-table-cell>
                                    <s-table-cell>
                                        <s-text weight={(offer.bundleViews || 0) > 0 ? "bold" : "regular"}>
                                            {(offer.bundleViews || 0).toLocaleString()}
                                        </s-text>
                                    </s-table-cell>
                                    <s-table-cell>
                                        <s-text weight={(offer.cartClicks || 0) > 0 ? "bold" : "regular"}>
                                            {(offer.cartClicks || 0).toLocaleString()}
                                        </s-text>
                                    </s-table-cell>
                                    <s-table-cell>
                                        <s-text tone="subdued">
                                            {(offer.bundleViews || 0) > 0
                                                ? `${(((offer.cartClicks || 0) / offer.bundleViews) * 100).toFixed(1)}%`
                                                : "0%"}
                                        </s-text>
                                    </s-table-cell>
                                    <s-table-cell>
                                        <s-text weight={offer.totalOrders > 0 ? "bold" : "regular"}>
                                            {offer.totalOrders}
                                        </s-text>
                                    </s-table-cell>
                                    <s-table-cell>
                                        <s-text weight={offer.totalSale > 0 ? "bold" : "regular"}>
                                            {currencySymbol}
                                            {offer.totalSale.toFixed(2)}
                                        </s-text>
                                    </s-table-cell>
                                </s-table-row>
                            );
                        })
                    )}
                </s-table-body>
            </s-table>

            {/* Pagination Controls */}
            {totalFilteredOffers > PAGE_SIZE && (
                <>
                    <s-divider />
                    <s-box paddingInline="base" paddingBlockEnd="small">
                        <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                            <s-text tone="subdued" size="small">
                                Showing {(safeCurrentPage - 1) * PAGE_SIZE + 1} – {Math.min(safeCurrentPage * PAGE_SIZE, totalFilteredOffers)} of {totalFilteredOffers} offers
                            </s-text>
                            {totalPages > 1 && (
                                <s-stack direction="inline" gap="small" alignItems="center">
                                    <s-button
                                        variant="secondary"
                                        icon="chevron-left"
                                        disabled={(safeCurrentPage <= 1 || isLoading) ? true : undefined}
                                        onClick={safeCurrentPage > 1 && !isLoading ? () => updateOfferParams({ opage: Math.max(1, safeCurrentPage - 1) }) : undefined}
                                        accessibilityLabel="Previous page"
                                    />
                                    <s-text weight="medium" size="small">
                                        Page {safeCurrentPage} of {totalPages}
                                    </s-text>
                                    <s-button
                                        variant="secondary"
                                        icon="chevron-right"
                                        disabled={(safeCurrentPage >= totalPages || isLoading) ? true : undefined}
                                        onClick={safeCurrentPage < totalPages && !isLoading ? () => updateOfferParams({ opage: Math.min(totalPages, safeCurrentPage + 1) }) : undefined}
                                        accessibilityLabel="Next page"
                                    />
                                </s-stack>
                            )}
                        </s-stack>
                    </s-box>
                </>
            )}
        </s-section>
    );
}
