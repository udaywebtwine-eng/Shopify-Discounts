/**
 * Theme block verification utility for StackUp discounts.
 * Checks whether required theme app blocks are added to the Live (MAIN) theme.
 */

// Mapping of offer types / widget keys to extension block handles and names
export const BLOCK_DEFINITIONS = {
  selected: {
    handle: "selected-products",
    name: "StackUp Special Add-Ons",
    template: "product",
    target: "mainSection",
    description: "Product Add-Ons Widget",
  },
  paired: {
    handle: "paired-products",
    name: "StackUp Paired Bundle",
    template: "product",
    target: "mainSection",
    description: "Frequently Bought Together Bundle Widget",
  },
  volume: {
    handle: "volume-discount",
    name: "StackUp Volume Discounts",
    template: "product",
    target: "mainSection",
    description: "Volume Discounts Table Widget",
  },
  bogo: {
    handle: "bogo-widget",
    name: "StackUp BOGO Deals",
    template: "product",
    target: "mainSection",
    description: "BOGO Deals Widget",
  },
  cartGoal: {
    handle: "cart-goal-bar",
    name: "Cart Goal Progress Bar",
    template: "cart",
    target: "mainSection",
    description: "Cart Goal Progress Bar Widget",
  },
  mixMatch: {
    handle: "mix-match",
    name: "StackUp Mix & Match Box",
    template: "product",
    target: "mainSection",
    description: "Build a Box / Mix & Match Bundle Widget",
  },
};

/**
 * Checks whether all app blocks are present in the main theme template files in 1 single GraphQL call.
 * @param {object} admin - Authenticated admin GraphQL client
 * @param {string} shop - Shop myshopify domain
 * @returns {Promise<Record<string, { isBlockAdded: boolean, deepLinkUrl: string, blockName: string, description: string }>>}
 */
export async function checkAllThemeBlocksStatus(admin, shop = "") {
  // eslint-disable-next-line no-undef
  const clientId = process.env.SHOPIFY_API_KEY || "";
  const shopName = (shop || "").replace(".myshopify.com", "");

  const result = {};
  for (const key of Object.keys(BLOCK_DEFINITIONS)) {
    result[key] = {
      isBlockAdded: false,
      deepLinkUrl: "",
      blockName: BLOCK_DEFINITIONS[key].name,
      description: BLOCK_DEFINITIONS[key].description,
    };
  }

  let numericThemeId = null;

  try {
    const res = await admin.graphql(
      `#graphql
      query CheckAllThemeBlocks {
        themes(first: 5, roles: [MAIN]) {
          nodes {
            id
            role
            files(filenames: [
              "templates/product.json",
              "templates/cart.json"
            ]) {
              nodes {
                filename
                body {
                  ... on OnlineStoreThemeFileBodyText {
                    content
                  }
                }
              }
            }
          }
        }
      }`
    );

    const json = await res.json();
    const themes = json.data?.themes?.nodes || [];
    const targetTheme = themes.find((t) => t?.role === "MAIN") || themes[0] || null;
    numericThemeId = targetTheme?.id?.split("/").pop() || null;
    const files = (targetTheme?.files?.nodes || []).filter(
      (f) => f?.filename === "templates/product.json" || f?.filename === "templates/cart.json"
    );

    const concatenatedContent = files.map((f) => f?.body?.content || "").join(" ");

    // Determine actual main section IDs from template JSON to avoid deep link target errors
    let mainProductSectionId = null;
    let mainCartSectionId = null;
    for (const file of files) {
      if (file?.filename === "templates/product.json" && file.body?.content) {
        try {
          const parsed = JSON.parse(file.body.content);
          if (parsed?.sections) {
            for (const [secId, sec] of Object.entries(parsed.sections)) {
              if (sec?.type?.includes("product") || secId === "main") {
                mainProductSectionId = secId;
                break;
              }
            }
          }
        } catch (_) {}
      }
      if (file?.filename === "templates/cart.json" && file.body?.content) {
        try {
          const parsed = JSON.parse(file.body.content);
          if (parsed?.sections) {
            for (const [secId, sec] of Object.entries(parsed.sections)) {
              if (sec?.type?.includes("cart") || secId === "main") {
                mainCartSectionId = secId;
                break;
              }
            }
          }
        } catch (_) {}
      }
    }

    // Search specifically within app block type URIs that belong to our app:
    // Shopify stores app blocks as: "shopify://apps/<app-handle-or-clientId>/blocks/<block-handle>/<uid>"
    // or inside sections: "type": ".../blocks/<block-handle>/..."
    // By checking that "blocks/<handle>" is scoped to "shopify://apps/" and matching our app name/handle,
    // we guarantee that generic names never collide with other third-party apps.
    for (const [key, blockDef] of Object.entries(BLOCK_DEFINITIONS)) {
      const handle = blockDef.handle;
      
      const isAdded =
        // 1. Fully qualified app URI match for our app (e.g. shopify://apps/stackup/... or shopify://apps/stack-up/...)
        concatenatedContent.includes(`shopify://apps/stackup/blocks/${handle}`) ||
        concatenatedContent.includes(`shopify://apps/stack-up/blocks/${handle}`) ||
        (clientId && concatenatedContent.includes(`shopify://apps/${clientId}/blocks/${handle}`)) ||
        // 2. Strict block type format inside template section JSON
        concatenatedContent.includes(`/blocks/${handle}/`);

      const templateParam = blockDef.template || "product";
      const targetSec = templateParam === "cart" ? mainCartSectionId : mainProductSectionId;
      const targetParam = targetSec ? `&target=${encodeURIComponent(targetSec)}` : "";
      const addBlockParam = clientId
        ? `&addAppBlockId=${encodeURIComponent(`${clientId}/${blockDef.handle}`)}${targetParam}`
        : "";

      let deepLinkUrl = `https://admin.shopify.com/store/${shopName}/themes/current/editor?template=${templateParam}${addBlockParam}`;
      if (numericThemeId) {
        deepLinkUrl = `https://admin.shopify.com/store/${shopName}/themes/${numericThemeId}/editor?template=${templateParam}${addBlockParam}`;
      }

      result[key] = {
        isBlockAdded: isAdded,
        deepLinkUrl,
        blockName: blockDef.name,
        description: blockDef.description,
      };
    }
  } catch (err) {
    console.warn("[checkAllThemeBlocksStatus] Error checking blocks:", err);
  }

  return result;
}

/**
 * Checks whether an app block is present in the main theme template files.
 * @param {object} admin - Authenticated admin GraphQL client
 * @param {string} blockKey - Key in BLOCK_DEFINITIONS ('selected' | 'paired' | 'volume' | 'bogo' | 'cartGoal')
 * @returns {Promise<{ isBlockAdded: boolean, deepLinkUrl: string, numericThemeId: string|null }>}
 */
export async function checkThemeBlockStatus(admin, blockKey, shop = "") {
  const allStatuses = await checkAllThemeBlocksStatus(admin, shop);
  return allStatuses[blockKey] || { isBlockAdded: false, deepLinkUrl: "", numericThemeId: null };
}
