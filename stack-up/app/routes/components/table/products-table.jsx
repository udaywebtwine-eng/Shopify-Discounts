/* eslint-disable react/prop-types */
import { useMemo } from "react";
import { useSearchParams, useNavigation } from "react-router";

const PAGE_SIZE = 10;

export default function ProductsTable({ productsList = [] }) {
    const [searchParams, setSearchParams] = useSearchParams();
    const navigation = useNavigation();
    const isLoading = navigation.state === "loading";

    const searchQuery = searchParams.get("pq") || "";
    const stockFilter = searchParams.get("pstock") || "ALL";
    const sortBy = searchParams.get("psort") || "orders_desc";
    const parsedPage = parseInt(searchParams.get("ppage") || "1", 10);
    const currentPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

    const updateProductParams = (updates) => {
        const next = new URLSearchParams(searchParams);
        for (const [key, value] of Object.entries(updates)) {
            if (
                value === undefined ||
                value === null ||
                value === "" ||
                (key === "pstock" && value === "ALL") ||
                (key === "psort" && value === "orders_desc") ||
                (key === "ppage" && Number(value) <= 1)
            ) {
                next.delete(key);
            } else {
                next.set(key, String(value));
            }
        }
        setSearchParams(next, { replace: true, preventScrollReset: true });
    };

    const filteredProducts = useMemo(() => {
        const query = searchQuery.toLowerCase().trim();
        return productsList
            .filter((p) => {
                const numericId = String(p.id || "").split("/").pop();
                const matchesQuery =
                    !query ||
                    (p.name && p.name.toLowerCase().includes(query)) ||
                    (numericId && numericId.includes(query));
                const qty = Number(p.availableQuantity) || 0;
                const matchesStock =
                    stockFilter === "ALL" ||
                    (stockFilter === "IN_STOCK" && qty > 0) ||
                    (stockFilter === "LOW_STOCK" && qty > 0 && qty <= 10) ||
                    (stockFilter === "OUT_OF_STOCK" && qty <= 0);
                return matchesQuery && matchesStock;
            })
            .sort((a, b) => {
                switch (sortBy) {
                    case "orders_desc":
                        return (Number(b.totalOrders) || 0) - (Number(a.totalOrders) || 0);
                    case "orders_asc":
                        return (Number(a.totalOrders) || 0) - (Number(b.totalOrders) || 0);
                    case "bundles_desc":
                        return (Number(b.bundleCount) || 0) - (Number(a.bundleCount) || 0);
                    case "bundles_asc":
                        return (Number(a.bundleCount) || 0) - (Number(b.bundleCount) || 0);
                    case "stock_desc":
                        return (Number(b.availableQuantity) || 0) - (Number(a.availableQuantity) || 0);
                    case "stock_asc":
                        return (Number(a.availableQuantity) || 0) - (Number(b.availableQuantity) || 0);
                    case "name_asc":
                        return (a.name || "").localeCompare(b.name || "");
                    case "name_desc":
                        return (b.name || "").localeCompare(a.name || "");
                    default:
                        return (Number(b.totalOrders) || 0) - (Number(a.totalOrders) || 0);
                }
            });
    }, [productsList, searchQuery, stockFilter, sortBy]);

    const totalFilteredProducts = filteredProducts.length;
    const totalPages = Math.max(1, Math.ceil(totalFilteredProducts / PAGE_SIZE));
    const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);

    const paginatedProducts = useMemo(() => {
        const start = (safeCurrentPage - 1) * PAGE_SIZE;
        return filteredProducts.slice(start, start + PAGE_SIZE);
    }, [filteredProducts, safeCurrentPage]);

    const isFilteredOrSorted =
        searchQuery.trim() !== "" || stockFilter !== "ALL" || sortBy !== "orders_desc";

    const handleClearFilters = () => {
        updateProductParams({ pq: "", pstock: "ALL", psort: "orders_desc", ppage: 1 });
    };

    const toggleColumnSort = (column) => {
        let nextSort = sortBy;
        if (column === "orders") {
            nextSort = sortBy === "orders_desc" ? "orders_asc" : "orders_desc";
        } else if (column === "bundles") {
            nextSort = sortBy === "bundles_desc" ? "bundles_asc" : "bundles_desc";
        } else if (column === "stock") {
            nextSort = sortBy === "stock_desc" ? "stock_asc" : "stock_desc";
        } else if (column === "name") {
            nextSort = sortBy === "name_asc" ? "name_desc" : "name_asc";
        }
        updateProductParams({ psort: nextSort, ppage: 1 });
    };

    return (
        <s-section heading="Top Selling Products" padding="none">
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
                        placeholder="Filter products by name or ID..."
                        value={searchQuery}
                        onInput={(e) => updateProductParams({ pq: e.target.value, ppage: 1 })}
                    />

                    <s-select
                        value={stockFilter}
                        disabled={isLoading ? true : undefined}
                        onChange={(e) => updateProductParams({ pstock: e.target.value, ppage: 1 })}
                    >
                        <s-option value="ALL">All Stock</s-option>
                        <s-option value="IN_STOCK">In Stock</s-option>
                        <s-option value="LOW_STOCK">Low Stock (1–10)</s-option>
                        <s-option value="OUT_OF_STOCK">Out of Stock</s-option>
                    </s-select>

                    <s-box>
                        <s-button
                            icon="sort"
                            variant="secondary"
                            accessibilityLabel="Sort products"
                            interestFor="sort-products-tooltip"
                            commandFor="sort-products-popover"
                            disabled={isLoading ? true : undefined}
                        />
                        <s-tooltip id="sort-products-tooltip">Sort</s-tooltip>
                        <s-popover id="sort-products-popover">
                            <s-box padding="small">
                                <s-choice-list
                                    label="Sort by"
                                    name="sort-products-by"
                                    onChange={(e) => {
                                        const val = (e.target.values && e.target.values[0]) || e.target.value;
                                        if (val) updateProductParams({ psort: val, ppage: 1 });
                                    }}
                                >
                                    <s-choice
                                        value="orders_desc"
                                        selected={sortBy === "orders_desc" ? true : undefined}
                                        onClick={() => updateProductParams({ psort: "orders_desc", ppage: 1 })}
                                    >
                                        Total Orders (high to low)
                                    </s-choice>
                                    <s-choice
                                        value="orders_asc"
                                        selected={sortBy === "orders_asc" ? true : undefined}
                                        onClick={() => updateProductParams({ psort: "orders_asc", ppage: 1 })}
                                    >
                                        Total Orders (low to high)
                                    </s-choice>
                                    <s-choice
                                        value="bundles_desc"
                                        selected={sortBy === "bundles_desc" ? true : undefined}
                                        onClick={() => updateProductParams({ psort: "bundles_desc", ppage: 1 })}
                                    >
                                        Bundle Count (high to low)
                                    </s-choice>
                                    <s-choice
                                        value="bundles_asc"
                                        selected={sortBy === "bundles_asc" ? true : undefined}
                                        onClick={() => updateProductParams({ psort: "bundles_asc", ppage: 1 })}
                                    >
                                        Bundle Count (low to high)
                                    </s-choice>
                                    <s-choice
                                        value="stock_desc"
                                        selected={sortBy === "stock_desc" ? true : undefined}
                                        onClick={() => updateProductParams({ psort: "stock_desc", ppage: 1 })}
                                    >
                                        Available Quantity (high to low)
                                    </s-choice>
                                    <s-choice
                                        value="stock_asc"
                                        selected={sortBy === "stock_asc" ? true : undefined}
                                        onClick={() => updateProductParams({ psort: "stock_asc", ppage: 1 })}
                                    >
                                        Available Quantity (low to high)
                                    </s-choice>
                                    <s-choice
                                        value="name_asc"
                                        selected={sortBy === "name_asc" ? true : undefined}
                                        onClick={() => updateProductParams({ psort: "name_asc", ppage: 1 })}
                                    >
                                        Product Name (A–Z)
                                    </s-choice>
                                    <s-choice
                                        value="name_desc"
                                        selected={sortBy === "name_desc" ? true : undefined}
                                        onClick={() => updateProductParams({ psort: "name_desc", ppage: 1 })}
                                    >
                                        Product Name (Z–A)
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

                <s-table-header-row>
                    <s-table-header>
                        <s-clickable onClick={() => toggleColumnSort("name")}>
                            <s-stack direction="inline" gap="small-400" alignItems="center">
                                <s-text weight={sortBy === "name_asc" || sortBy === "name_desc" ? "bold" : "regular"}>
                                    Product Name
                                </s-text>
                                {sortBy === "name_asc" && <s-icon type="caret-up" size="small" />}
                                {sortBy === "name_desc" && <s-icon type="caret-down" size="small" />}
                            </s-stack>
                        </s-clickable>
                    </s-table-header>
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
                        <s-clickable onClick={() => toggleColumnSort("bundles")}>
                            <s-stack direction="inline" gap="small-400" alignItems="center">
                                <s-text weight={sortBy === "bundles_desc" || sortBy === "bundles_asc" ? "bold" : "regular"}>
                                    Bundle Count
                                </s-text>
                                {sortBy === "bundles_desc" && <s-icon type="caret-down" size="small" />}
                                {sortBy === "bundles_asc" && <s-icon type="caret-up" size="small" />}
                            </s-stack>
                        </s-clickable>
                    </s-table-header>
                    <s-table-header>
                        <s-clickable onClick={() => toggleColumnSort("stock")}>
                            <s-stack direction="inline" gap="small-400" alignItems="center">
                                <s-text weight={sortBy === "stock_desc" || sortBy === "stock_asc" ? "bold" : "regular"}>
                                    Available Quantity
                                </s-text>
                                {sortBy === "stock_desc" && <s-icon type="caret-down" size="small" />}
                                {sortBy === "stock_asc" && <s-icon type="caret-up" size="small" />}
                            </s-stack>
                        </s-clickable>
                    </s-table-header>
                </s-table-header-row>

                <s-table-body>
                    {filteredProducts.length === 0 ? (
                        <s-empty-state heading={isFilteredOrSorted ? "No products found" : "No products yet"}>
                            <s-box slot="graphic" maxInlineSize="160px">
                                <s-image
                                    aspectRatio="16/10"
                                    src={isFilteredOrSorted ? "/empty-no-results.svg" : "/empty-no-offers.svg"}
                                    alt={isFilteredOrSorted ? "No products found" : "No products yet"}
                                />
                            </s-box>
                            <s-text slot="subheading">
                                {isFilteredOrSorted
                                    ? "No matching products found. Clear your filters to see all products."
                                    : "Products will appear here once customers start ordering from your offers."}
                            </s-text>
                            {isFilteredOrSorted && (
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
                            )}
                        </s-empty-state>
                    ) : (
                        paginatedProducts.map((prod) => {
                            const numericId = String(prod.id || "").split("/").pop();
                            const productUrl = numericId ? `shopify:admin/products/${numericId}` : "#";

                            return (
                                <s-table-row key={prod.id}>
                                    <s-table-cell>
                                        <s-stack direction="inline" gap="small-200" alignItems="center">
                                            {prod.image ? (
                                                <s-thumbnail
                                                    src={prod.image}
                                                    alt={prod.name}
                                                    size="small"
                                                />
                                            ) : (
                                                <s-thumbnail
                                                    alt={prod.name}
                                                    size="small"
                                                />
                                            )}
                                            <s-link href={productUrl} target="_blank">
                                                <s-text weight="bold">{prod.name}</s-text>
                                            </s-link>
                                        </s-stack>
                                    </s-table-cell>
                                    <s-table-cell>
                                        <s-text weight={prod.totalOrders > 0 ? "bold" : "regular"}>
                                            {prod.totalOrders}
                                        </s-text>
                                    </s-table-cell>
                                    <s-table-cell>{prod.bundleCount}</s-table-cell>
                                    <s-table-cell>
                                        {prod.availableQuantity <= 0 ? (
                                            <s-badge tone="critical" icon="alert-octagon">Out of stock</s-badge>
                                        ) : prod.availableQuantity <= 5 ? (
                                            <s-badge tone="warning" icon="alert-circle">{prod.availableQuantity} in stock</s-badge>
                                        ) : prod.availableQuantity <= 10 ? (
                                            <s-badge tone="caution" icon="alert-triangle">{prod.availableQuantity} in stock</s-badge>
                                        ) : (
                                            <s-badge tone="success" icon="check-circle">{prod.availableQuantity} in stock</s-badge>
                                        )}
                                    </s-table-cell>
                                </s-table-row>
                            );
                        })
                    )}
                </s-table-body>
            </s-table>

            {/* Pagination Controls */}
            {totalFilteredProducts > PAGE_SIZE && (
                <>
                    <s-divider />
                    <s-box paddingInline="base" paddingBlock="small">
                        <s-stack direction="inline" justifyContent="space-between" alignItems="center">
                            <s-text tone="subdued" size="small">
                                Showing {(safeCurrentPage - 1) * PAGE_SIZE + 1} – {Math.min(safeCurrentPage * PAGE_SIZE, totalFilteredProducts)} of {totalFilteredProducts} products
                            </s-text>
                            {totalPages > 1 && (
                                <s-stack direction="inline" gap="small" alignItems="center">
                                    <s-button
                                        variant="secondary"
                                        icon="chevron-left"
                                        disabled={(safeCurrentPage <= 1 || isLoading) ? true : undefined}
                                        onClick={safeCurrentPage > 1 && !isLoading ? () => updateProductParams({ ppage: Math.max(1, safeCurrentPage - 1) }) : undefined}
                                        accessibilityLabel="Previous page"
                                    />
                                    <s-text weight="medium" size="small">
                                        Page {safeCurrentPage} of {totalPages}
                                    </s-text>
                                    <s-button
                                        variant="secondary"
                                        icon="chevron-right"
                                        disabled={(safeCurrentPage >= totalPages || isLoading) ? true : undefined}
                                        onClick={safeCurrentPage < totalPages && !isLoading ? () => updateProductParams({ ppage: Math.min(totalPages, safeCurrentPage + 1) }) : undefined}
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
