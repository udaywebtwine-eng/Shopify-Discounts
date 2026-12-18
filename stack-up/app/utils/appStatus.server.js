import db from "../db.server.js";

/**
 * Extracts raw text content from a GraphQL theme file response (nodes or edges).
 */
export function extractThemeFileContent(themeNode, filename) {
  const files = themeNode?.files?.nodes || themeNode?.files?.edges?.map((e) => e?.node) || [];
  if (!filename) {
    return files[0]?.body?.content || "";
  }
  const match = files.find((f) => f?.filename === filename);
  return match?.body?.content || "";
}

/**
 * Checks whether the StackUp App Embed block is enabled inside settings_data.json content.
 */
export function isStackUpEmbedEnabledInContent(rawContent, clientId) {
  if (!rawContent || typeof rawContent !== "string") return false;
  try {
    const cleanContent = rawContent.replace(/\/\*[\s\S]*?\*\//g, "").trim();
    const start = cleanContent.indexOf("{");
    const end = cleanContent.lastIndexOf("}");
    const validJson = start !== -1 && end !== -1 ? cleanContent.slice(start, end + 1) : cleanContent;

    const settings = JSON.parse(validJson);
    const blocks = settings?.current?.blocks || {};

    for (const [, block] of Object.entries(blocks)) {
      const type = block?.type || "";
      const isStackUp =
        (clientId && type.includes(clientId)) ||
        type.toLowerCase().includes("stack-up") ||
        type.toLowerCase().includes("stackup");
      const isEmbed = type.includes("app-embed") || type.includes("embed");

      if (isStackUp && isEmbed) {
        return block.disabled !== true;
      }
    }
  } catch {
    // Ignore malformed settings_data.json
  }
  return false;
}

/**
 * Silently synchronizes the shop metafield "stack_up.stack_up_app_enabled"
 * based on whether StackUp's App Embed toggle is enabled in the live (MAIN) OR any draft (UNPUBLISHED) theme.
 *
 * Storefront theme isolation (`html.stackup-active` / `#stackup-embed-marker` + JS/Function proofs)
 * ensures a live theme with App Embed OFF never displays widgets or applies discounts during Draft testing.
 */
export async function syncAppStatusMetafield(admin) {
  let isAppEmbedEnabled = false;
  let numericThemeId = null;

  try {
    const res = await admin.graphql(
      `#graphql
      query CheckThemeEmbedAndMetafield {
        shop {
          id
          myshopifyDomain
          metafield(namespace: "stack_up", key: "stack_up_app_enabled") {
            value
          }
        }
        themes(first: 15, roles: [MAIN, UNPUBLISHED]) {
          nodes {
            id
            role
            files(filenames: ["config/settings_data.json"]) {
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
    if (json.errors) {
      console.warn("[StackUp] GraphQL returned errors while querying theme files:", JSON.stringify(json.errors));
    }

    const shop = json.data?.shop;
    const shopId = shop?.id;
    const currentMetafieldValue = shop?.metafield?.value;

    const allThemes = json.data?.themes?.nodes || [];
    const mainTheme = allThemes.find((t) => t?.role === "MAIN") || allThemes[0] || null;
    const draftThemes = allThemes.filter((t) => t !== mainTheme);
    const orderedThemes = mainTheme ? [mainTheme, ...draftThemes] : draftThemes;

    // eslint-disable-next-line no-undef
    const clientId = process.env.SHOPIFY_API_KEY || "380f85696f0880b3c3cac458c82aefe6";
    const mainThemeId = mainTheme?.id?.split("/").pop() || null;
    numericThemeId = mainThemeId;

    let enabledMain = false;
    let firstEnabledDraftId = null;

    for (const theme of orderedThemes) {
      const tid = theme?.id?.split("/").pop() || null;
      if (!tid) continue;

      let content = extractThemeFileContent(theme, "config/settings_data.json");

      // Fallback: REST Asset API if GraphQL file content is unavailable
      if (!content) {
        try {
          const restRes = await admin.rest.get({
            path: `themes/${tid}/assets.json`,
            query: { "asset[key]": "config/settings_data.json" },
          });
          const restJson = await restRes.json();
          content = restJson?.asset?.value || "";
        } catch (restErr) {
          console.warn("[StackUp] REST fallback for settings_data.json failed for theme", tid, restErr.message || restErr);
        }
      }

      if (content && isStackUpEmbedEnabledInContent(content, clientId)) {
        if (theme === mainTheme) {
          enabledMain = true;
          break;
        } else if (!firstEnabledDraftId) {
          firstEnabledDraftId = tid;
        }
      }
    }

    const isEnabledAnywhere = enabledMain || Boolean(firstEnabledDraftId);
    let isBillingPaused = false;
    if (shop?.myshopifyDomain) {
      try {
        const bare = shop.myshopifyDomain.replace(/\.myshopify\.com$/i, "");
        const billing = await db.shopBilling.findFirst({
          where: { shop: { in: [shop.myshopifyDomain, bare, `${bare}.myshopify.com`] } },
          select: { billingPaused: true },
        });
        isBillingPaused = Boolean(billing?.billingPaused);
      } catch {
        // Ignore if billing table not yet pushed
      }
    }
    const desiredValue = isEnabledAnywhere && !isBillingPaused ? "true" : "false";

    // Admin UI status strictly targets the Live (MAIN) theme so setup progress
    // stays pending until the merchant enables App Embed on their live theme.
    isAppEmbedEnabled = enabledMain;
    numericThemeId = mainThemeId;

    // Only update if the value has changed to avoid unnecessary API mutations
    if (shopId && currentMetafieldValue !== desiredValue) {
      const setRes = await admin.graphql(
        `#graphql
        mutation SyncAppStatus($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            metafields {
              id
              value
            }
            userErrors {
              field
              message
            }
          }
        }`,
        {
          variables: {
            metafields: [
              {
                ownerId: shopId,
                namespace: "stack_up",
                key: "stack_up_app_enabled",
                type: "single_line_text_field",
                value: desiredValue,
              },
            ],
          },
        }
      );
      if (!setRes.ok) {
        console.warn(`[StackUp] SyncAppStatus HTTP ${setRes.status}`);
      } else {
        const setJson = await setRes.json();
        const setErrs = setJson?.data?.metafieldsSet?.userErrors || [];
        if (Array.isArray(setJson?.errors) && setJson.errors.length > 0) {
          console.warn("[StackUp] SyncAppStatus GraphQL errors:", setJson.errors);
        } else if (setErrs.length > 0) {
          console.warn("[StackUp] SyncAppStatus userErrors:", setErrs);
        }
      }
    }
  } catch (err) {
    console.warn("[StackUp] Could not sync app status metafield:", err);
  }

  return { isAppEmbedEnabled, numericThemeId };
}

/**
 * Explicitly sets the global shop metafield "stack_up.stack_up_app_enabled"
 * (used when billing pauses or resumes the app without touching offer/product metafields).
 */
export async function forceAppStatusMetafield(admin, enabled) {
  if (!admin) return false;
  try {
    const shopRes = await admin.graphql(`#graphql
      query GetShopIdForBillingToggle {
        shop {
          id
        }
      }
    `);
    const shopJson = await shopRes.json();
    const shopId = shopJson?.data?.shop?.id;
    if (!shopId) return false;

    const res = await admin.graphql(
      `#graphql
      mutation ForceStackUpAppStatus($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            id
            value
          }
          userErrors {
            field
            message
          }
        }
      }`,
      {
        variables: {
          metafields: [
            {
              ownerId: shopId,
              namespace: "stack_up",
              key: "stack_up_app_enabled",
              type: "single_line_text_field",
              value: enabled ? "true" : "false",
            },
          ],
        },
      }
    );
    if (!res.ok) {
      console.warn(`[StackUp] ForceStackUpAppStatus HTTP ${res.status}`);
      return false;
    }
    const json = await res.json();
    if (Array.isArray(json?.errors) && json.errors.length > 0) {
      console.warn("[StackUp] ForceStackUpAppStatus GraphQL errors:", json.errors);
      return false;
    }
    const userErrors = json?.data?.metafieldsSet?.userErrors || [];
    if (userErrors.length > 0) {
      console.warn("[StackUp] ForceStackUpAppStatus userErrors:", userErrors);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[StackUp] Could not force app status metafield:", err?.message || err);
    return false;
  }
}
