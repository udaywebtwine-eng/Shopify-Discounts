/**
 * Master Discount Engine Helper for StackUp
 * 
 * Manages the single permanent automatic discounts in Shopify Admin:
 * 1. "StackUp Selected Products (Do Not Delete)" -> backed by selected-products-discount function
 * 2. "StackUp Paired Products (Do Not Delete)"   -> backed by paired-products-discount function
 * 
 * Individual offers are stored in PostgreSQL DB and synced to Shop Metafields.
 * Offers never create separate discount nodes in Shopify Admin, eliminating
 * "Discount does not exist" and "Invalid id" errors permanently.
 */

export const MASTER_SELECTED_TITLE = "StackUp Selected Products (Do Not Delete)";
export const MASTER_PAIRED_TITLE = "StackUp Paired Products (Do Not Delete)";
export const MASTER_VOLUME_TITLE = "StackUp Volume Discounts (Do Not Delete)";
export const MASTER_BOGO_TITLE = "StackUp BOGO & Buy X Get Y (Do Not Delete)";
export const MASTER_CART_GOAL_TITLE = "StackUp Cart Goal (Do Not Delete)";
export const MASTER_CART_GOAL_SHIPPING_TITLE = "StackUp Cart Goal Free Shipping (Do Not Delete)";
export const MASTER_MIX_MATCH_TITLE = "StackUp Mix & Match (Do Not Delete)";
export const MASTER_PRODUCT_DISCOUNT_TITLE = "StackUp Product Discount (Do Not Delete)";

/**
 * Queries all Shopify Functions installed in the store to find function IDs.
 */
export async function getInstalledFunctionIds(admin) {
  try {
    const res = await admin.graphql(
      `#graphql
      query GetInstalledFunctions {
        shopifyFunctions(first: 25) {
          nodes {
            id
            title
            apiType
          }
        }
      }`
    );
    const json = await res.json();
    const functions = json.data?.shopifyFunctions?.nodes || [];

    const selectedFn = functions.find(
      (fn) =>
        fn.title?.toLowerCase().includes("selected") ||
        fn.id?.toLowerCase().includes("selected")
    );
    const pairedFn = functions.find(
      (fn) =>
        fn.title?.toLowerCase().includes("paired") ||
        fn.id?.toLowerCase().includes("paired")
    );
    const volumeFn = functions.find(
      (fn) =>
        fn.title?.toLowerCase().includes("volume") ||
        fn.id?.toLowerCase().includes("volume")
    );
    const bogoFn = functions.find(
      (fn) =>
        fn.title?.toLowerCase().includes("bogo") ||
        fn.id?.toLowerCase().includes("bogo") ||
        fn.title?.toLowerCase().includes("bxgy") ||
        fn.id?.toLowerCase().includes("bxgy")
    );
    const cartGoalFn = functions.find(
      (fn) =>
        fn.title?.toLowerCase().includes("cart-goal") ||
        fn.title?.toLowerCase().includes("cart_goal") ||
        fn.title?.toLowerCase().includes("cart goal") ||
        fn.id?.toLowerCase().includes("cart-goal") ||
        fn.id?.toLowerCase().includes("cart_goal")
    );
    const mixMatchFn = functions.find(
      (fn) =>
        fn.title?.toLowerCase().includes("mix-match") ||
        fn.title?.toLowerCase().includes("mix_match") ||
        fn.title?.toLowerCase().includes("mix match") ||
        fn.id?.toLowerCase().includes("mix-match") ||
        fn.id?.toLowerCase().includes("mix_match")
    );
    const productDiscountFn = functions.find(
      (fn) =>
        fn.title?.toLowerCase().includes("product-discount") ||
        fn.title?.toLowerCase().includes("product_discount") ||
        fn.title?.toLowerCase().includes("product discount") ||
        fn.id?.toLowerCase().includes("product-discount") ||
        fn.id?.toLowerCase().includes("product_discount")
    );

    return {
      selectedFunctionId: selectedFn?.id || null,
      pairedFunctionId: pairedFn?.id || null,
      volumeFunctionId: volumeFn?.id || null,
      bogoFunctionId: bogoFn?.id || null,
      cartGoalFunctionId: cartGoalFn?.id || null,
      mixMatchFunctionId: mixMatchFn?.id || null,
      productDiscountFunctionId: productDiscountFn?.id || null,
    };
  } catch (err) {
    console.error("[MasterDiscount] Error querying shopifyFunctions:", err);
    return { selectedFunctionId: null, pairedFunctionId: null, volumeFunctionId: null, bogoFunctionId: null, cartGoalFunctionId: null, mixMatchFunctionId: null, productDiscountFunctionId: null };
  }
}

/**
 * Retrieves the status of both master discounts from Shopify Admin.
 */
export async function getMasterDiscountsStatus(admin) {
  try {
    const res = await admin.graphql(
      `#graphql
      query GetMasterDiscounts {
        discountNodes(first: 50) {
          nodes {
            id
            discount {
              __typename
              ... on DiscountAutomaticApp {
                title
                status
                discountClasses
                combinesWith {
                  orderDiscounts
                  productDiscounts
                  shippingDiscounts
                }
                appDiscountType {
                  functionId
                }
              }
            }
          }
        }
      }`
    );
    const json = await res.json();
    const nodes = json.data?.discountNodes?.nodes || [];

    let selectedMaster = null;
    let pairedMaster = null;
    let volumeMaster = null;
    let bogoMaster = null;
    let cartGoalMaster = null;
    let cartGoalShippingMaster = null;
    let mixMatchMaster = null;
    let productDiscountMaster = null;

    for (const node of nodes) {
      const disc = node.discount;
      if (!disc || disc.__typename !== "DiscountAutomaticApp") continue;

      const titleLower = (disc.title || "").toLowerCase();
      const classes = (disc.discountClasses || []).map((c) => String(c).toUpperCase());

      if (titleLower.includes("stackup selected products") || disc.title === MASTER_SELECTED_TITLE) {
        selectedMaster = {
          nodeId: node.id,
          numericId: node.id.split("/").pop(),
          title: disc.title,
          status: disc.status,
          discountClasses: classes,
          combinesWith: disc.combinesWith || {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
          },
        };
      } else if (titleLower.includes("stackup paired products") || disc.title === MASTER_PAIRED_TITLE) {
        pairedMaster = {
          nodeId: node.id,
          numericId: node.id.split("/").pop(),
          title: disc.title,
          status: disc.status,
          discountClasses: classes,
          combinesWith: disc.combinesWith || {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
          },
        };
      } else if (titleLower.includes("stackup volume") || disc.title === MASTER_VOLUME_TITLE) {
        volumeMaster = {
          nodeId: node.id,
          numericId: node.id.split("/").pop(),
          title: disc.title,
          status: disc.status,
          discountClasses: classes,
          combinesWith: disc.combinesWith || {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
          },
        };
      } else if (titleLower.includes("stackup bogo") || disc.title === MASTER_BOGO_TITLE) {
        bogoMaster = {
          nodeId: node.id,
          numericId: node.id.split("/").pop(),
          title: disc.title,
          status: disc.status,
          discountClasses: classes,
          combinesWith: disc.combinesWith || {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
          },
        };
      } else if (titleLower.includes("stackup cart goal free shipping") || disc.title === MASTER_CART_GOAL_SHIPPING_TITLE) {
        cartGoalShippingMaster = {
          nodeId: node.id,
          numericId: node.id.split("/").pop(),
          title: disc.title,
          status: disc.status,
          discountClasses: classes,
          combinesWith: disc.combinesWith || {
            orderDiscounts: true,
            productDiscounts: true,
            shippingDiscounts: true,
          },
        };
      } else if (titleLower.includes("stackup cart goal") || disc.title === MASTER_CART_GOAL_TITLE) {
        cartGoalMaster = {
          nodeId: node.id,
          numericId: node.id.split("/").pop(),
          title: disc.title,
          status: disc.status,
          discountClasses: classes,
          combinesWith: disc.combinesWith || {
            orderDiscounts: true,
            productDiscounts: true,
            shippingDiscounts: true,
          },
        };
      } else if (titleLower.includes("stackup mix & match") || titleLower.includes("stackup mix-match") || disc.title === MASTER_MIX_MATCH_TITLE) {
        mixMatchMaster = {
          nodeId: node.id,
          numericId: node.id.split("/").pop(),
          title: disc.title,
          status: disc.status,
          discountClasses: classes,
          combinesWith: disc.combinesWith || {
            orderDiscounts: true,
            productDiscounts: true,
            shippingDiscounts: true,
          },
        };
      } else if (titleLower.includes("stackup product discount") || disc.title === MASTER_PRODUCT_DISCOUNT_TITLE) {
        productDiscountMaster = {
          nodeId: node.id,
          numericId: node.id.split("/").pop(),
          title: disc.title,
          status: disc.status,
          discountClasses: classes,
          combinesWith: disc.combinesWith || {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
          },
        };
      }
    }

    return { selectedMaster, pairedMaster, volumeMaster, bogoMaster, cartGoalMaster, cartGoalShippingMaster, mixMatchMaster, productDiscountMaster };
  } catch (err) {
    console.error("[MasterDiscount] Error querying master discount nodes:", err);
    return { selectedMaster: null, pairedMaster: null, volumeMaster: null, bogoMaster: null, cartGoalMaster: null, cartGoalShippingMaster: null, mixMatchMaster: null, productDiscountMaster: null };
  }
}

/**
 * Creates the Master Automatic Discount in Shopify for Selected Products.
 */
export async function createMasterSelectedDiscount(admin, functionId, combinations = {}) {
  const mutation = `#graphql
    mutation CreateMasterSelectedDiscount($automaticAppDiscount: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
        automaticAppDiscount {
          discountId
          title
          status
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const variables = {
    automaticAppDiscount: {
      title: MASTER_SELECTED_TITLE,
      functionId,
      startsAt: new Date().toISOString(),
      discountClasses: ["PRODUCT"],
      combinesWith: {
        orderDiscounts: combinations.orderDiscounts !== false,
        productDiscounts: Boolean(combinations.productDiscounts),
        shippingDiscounts: combinations.shippingDiscounts !== false,
      },
      metafields: [
        {
          namespace: "$app:discount",
          key: "function_configuration",
          type: "json",
          value: JSON.stringify({ isMaster: true }),
        },
      ],
    },
  };

  const res = await admin.graphql(mutation, { variables });
  const json = await res.json();
  const userErrors = json.data?.discountAutomaticAppCreate?.userErrors || [];
  if (userErrors.length > 0) {
    console.error("[MasterDiscount] Error creating Selected master discount:", userErrors);
    throw new Error(userErrors.map((e) => e.message).join(", "));
  }

  const created = json.data?.discountAutomaticAppCreate?.automaticAppDiscount;
  return created;
}

/**
 * Creates the Master Automatic Discount in Shopify for Paired Products.
 */
export async function createMasterPairedDiscount(admin, functionId, combinations = {}) {
  const mutation = `#graphql
    mutation CreateMasterPairedDiscount($automaticAppDiscount: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
        automaticAppDiscount {
          discountId
          title
          status
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const variables = {
    automaticAppDiscount: {
      title: MASTER_PAIRED_TITLE,
      functionId,
      startsAt: new Date().toISOString(),
      discountClasses: ["ORDER"],
      combinesWith: {
        orderDiscounts: combinations.orderDiscounts !== false,
        productDiscounts: Boolean(combinations.productDiscounts),
        shippingDiscounts: combinations.shippingDiscounts !== false,
      },
      metafields: [
        {
          namespace: "$app:discount",
          key: "function_configuration",
          type: "json",
          value: JSON.stringify({ isMaster: true }),
        },
      ],
    },
  };

  const res = await admin.graphql(mutation, { variables });
  const json = await res.json();
  const userErrors = json.data?.discountAutomaticAppCreate?.userErrors || [];
  if (userErrors.length > 0) {
    console.error("[MasterDiscount] Error creating Paired master discount:", userErrors);
    throw new Error(userErrors.map((e) => e.message).join(", "));
  }

  const created = json.data?.discountAutomaticAppCreate?.automaticAppDiscount;
  return created;
}

/**
 * Creates the Master Automatic Discount in Shopify for Volume Discounts / Quantity Breaks.
 */
export async function createMasterVolumeDiscount(admin, functionId, combinations = {}) {
  const mutation = `#graphql
    mutation CreateMasterVolumeDiscount($automaticAppDiscount: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
        automaticAppDiscount {
          discountId
          title
          status
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const variables = {
    automaticAppDiscount: {
      title: MASTER_VOLUME_TITLE,
      functionId,
      startsAt: new Date().toISOString(),
      discountClasses: ["PRODUCT"],
      combinesWith: {
        orderDiscounts: combinations.orderDiscounts !== false,
        productDiscounts: Boolean(combinations.productDiscounts),
        shippingDiscounts: combinations.shippingDiscounts !== false,
      },
      metafields: [
        {
          namespace: "$app:discount",
          key: "function_configuration",
          type: "json",
          value: JSON.stringify({ isMaster: true }),
        },
      ],
    },
  };

  const res = await admin.graphql(mutation, { variables });
  const json = await res.json();
  const userErrors = json.data?.discountAutomaticAppCreate?.userErrors || [];
  if (userErrors.length > 0) {
    console.error("[MasterDiscount] Error creating Volume master discount:", userErrors);
    throw new Error(userErrors.map((e) => e.message).join(", "));
  }

  const created = json.data?.discountAutomaticAppCreate?.automaticAppDiscount;
  return created;
}

/**
 * Creates the Master Automatic Discount in Shopify for BOGO & Buy X Get Y.
 */
export async function createMasterBogoDiscount(admin, functionId, combinations = {}) {
  const mutation = `#graphql
    mutation CreateMasterBogoDiscount($automaticAppDiscount: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
        automaticAppDiscount {
          discountId
          title
          status
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const variables = {
    automaticAppDiscount: {
      title: MASTER_BOGO_TITLE,
      functionId,
      startsAt: new Date().toISOString(),
      discountClasses: ["PRODUCT"],
      combinesWith: {
        orderDiscounts: combinations.orderDiscounts !== false,
        productDiscounts: Boolean(combinations.productDiscounts),
        shippingDiscounts: combinations.shippingDiscounts !== false,
      },
      metafields: [
        {
          namespace: "$app:discount",
          key: "function_configuration",
          type: "json",
          value: JSON.stringify({ isMaster: true }),
        },
      ],
    },
  };

  const res = await admin.graphql(mutation, { variables });
  const json = await res.json();
  const userErrors = json.data?.discountAutomaticAppCreate?.userErrors || [];
  if (userErrors.length > 0) {
    console.error("[MasterDiscount] Error creating BOGO master discount:", userErrors);
    throw new Error(userErrors.map((e) => e.message).join(", "));
  }

  const created = json.data?.discountAutomaticAppCreate?.automaticAppDiscount;
  return created;
}

/**
 * Creates the Master Automatic Discount in Shopify for Cart Goal.
 * Uses BOTH PRODUCT and SHIPPING discount classes so a single discount node powers:
 * - Line item tier discounts (% or $)
 * - 100% Free Gift products
 * - Free Shipping on delivery rates
 */
export async function createMasterCartGoalDiscount(admin, functionId, combinations = {}) {
  const mutation = `#graphql
    mutation CreateMasterCartGoalDiscount($automaticAppDiscount: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
        automaticAppDiscount {
          discountId
          title
          status
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const variables = {
    automaticAppDiscount: {
      title: MASTER_CART_GOAL_TITLE,
      functionId,
      startsAt: new Date().toISOString(),
      discountClasses: ["PRODUCT", "SHIPPING"],
      combinesWith: {
        orderDiscounts: combinations.orderDiscounts !== false,
        productDiscounts: Boolean(combinations.productDiscounts),
        shippingDiscounts: combinations.shippingDiscounts !== false,
      },
      metafields: [
        {
          namespace: "$app:discount",
          key: "function_configuration",
          type: "json",
          value: JSON.stringify({ isMaster: true }),
        },
      ],
    },
  };

  const res = await admin.graphql(mutation, { variables });
  const json = await res.json();
  const userErrors = json.data?.discountAutomaticAppCreate?.userErrors || [];
  if (userErrors.length > 0) {
    console.error("[MasterDiscount] Error creating Cart Goal master discount:", userErrors);
    throw new Error(userErrors.map((e) => e.message).join(", "));
  }

  const created = json.data?.discountAutomaticAppCreate?.automaticAppDiscount;
  return created;
}

/**
 * Creates the Master Automatic Discount in Shopify for Mix & Match.
 */
export async function createMasterMixMatchDiscount(admin, functionId, combinations = {}) {
  const mutation = `#graphql
    mutation CreateMasterMixMatchDiscount($automaticAppDiscount: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
        automaticAppDiscount {
          discountId
          title
          status
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const variables = {
    automaticAppDiscount: {
      title: MASTER_MIX_MATCH_TITLE,
      functionId,
      startsAt: new Date().toISOString(),
      discountClasses: ["PRODUCT"],
      combinesWith: {
        orderDiscounts: combinations.orderDiscounts !== false,
        productDiscounts: Boolean(combinations.productDiscounts),
        shippingDiscounts: combinations.shippingDiscounts !== false,
      },
      metafields: [
        {
          namespace: "$app:discount",
          key: "function_configuration",
          type: "json",
          value: JSON.stringify({ isMaster: true }),
        },
      ],
    },
  };

  const res = await admin.graphql(mutation, { variables });
  const json = await res.json();
  const userErrors = json.data?.discountAutomaticAppCreate?.userErrors || [];
  if (userErrors.length > 0) {
    console.error("[MasterDiscount] Error creating Mix & Match master discount:", userErrors);
    throw new Error(userErrors.map((e) => e.message).join(", "));
  }

  const created = json.data?.discountAutomaticAppCreate?.automaticAppDiscount;
  return created;
}

/**
 * Creates the Master Automatic Discount in Shopify for Product / Flash Sale Discounts.
 */
export async function createMasterProductDiscount(admin, functionId, combinations = {}) {
  const mutation = `#graphql
    mutation CreateMasterProductDiscount($automaticAppDiscount: DiscountAutomaticAppInput!) {
      discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
        automaticAppDiscount {
          discountId
          title
          status
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const variables = {
    automaticAppDiscount: {
      title: MASTER_PRODUCT_DISCOUNT_TITLE,
      functionId,
      startsAt: new Date().toISOString(),
      discountClasses: ["PRODUCT"],
      combinesWith: {
        orderDiscounts: combinations.orderDiscounts !== false,
        productDiscounts: Boolean(combinations.productDiscounts),
        shippingDiscounts: combinations.shippingDiscounts !== false,
      },
      metafields: [
        {
          namespace: "$app:discount",
          key: "function_configuration",
          type: "json",
          value: JSON.stringify({ isMaster: true }),
        },
      ],
    },
  };

  const res = await admin.graphql(mutation, { variables });
  const json = await res.json();
  const userErrors = json.data?.discountAutomaticAppCreate?.userErrors || [];
  if (userErrors.length > 0) {
    console.error("[MasterDiscount] Error creating Product Discount master discount:", userErrors);
    throw new Error(userErrors.map((e) => e.message).join(", "));
  }

  const created = json.data?.discountAutomaticAppCreate?.automaticAppDiscount;
  return created;
}

/**
 * Ensures all Master Discounts exist in Shopify Admin.
 * Recreates them automatically if missing.
 */
export async function ensureMasterDiscounts(admin, options = {}) {
  let { selectedMaster, pairedMaster, volumeMaster, bogoMaster, cartGoalMaster, cartGoalShippingMaster, mixMatchMaster, productDiscountMaster } = await getMasterDiscountsStatus(admin);
  const { selectedFunctionId, pairedFunctionId, volumeFunctionId, bogoFunctionId, cartGoalFunctionId, mixMatchFunctionId, productDiscountFunctionId } = await getInstalledFunctionIds(admin);

  let updatedSelected = selectedMaster;
  let updatedPaired = pairedMaster;
  let updatedVolume = volumeMaster;
  let updatedBogo = bogoMaster;
  let updatedCartGoal = cartGoalMaster;
  let updatedMixMatch = mixMatchMaster;
  let updatedProductDiscount = productDiscountMaster;

  if (!selectedMaster && selectedFunctionId) {
    try {
      const created = await createMasterSelectedDiscount(admin, selectedFunctionId, options.selectedCombinations);
      if (created) {
        updatedSelected = {
          nodeId: created.discountId,
          numericId: created.discountId.split("/").pop(),
          title: created.title,
          status: created.status,
          combinesWith: {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
          },
        };
      }
    } catch (e) {
      console.warn("[MasterDiscount] Could not auto-create Selected master discount:", e.message);
    }
  } else if (selectedMaster && selectedMaster.status !== "ACTIVE" && selectedMaster.nodeId) {
    // If merchant deactivated it in Shopify Admin, reactivate it automatically
    try {
      await admin.graphql(
        `#graphql
        mutation ReactivateSelectedMaster($id: ID!) {
          discountAutomaticActivate(id: $id) {
            automaticDiscountNode {
              id
            }
            userErrors {
              message
            }
          }
        }`,
        { variables: { id: selectedMaster.nodeId } }
      );
      if (updatedSelected) updatedSelected.status = "ACTIVE";
    } catch (actErr) {
      console.warn("[MasterDiscount] Could not auto-reactivate Selected master discount:", actErr);
    }
  }

  if (!pairedMaster && pairedFunctionId) {
    try {
      const created = await createMasterPairedDiscount(admin, pairedFunctionId, options.pairedCombinations);
      if (created) {
        updatedPaired = {
          nodeId: created.discountId,
          numericId: created.discountId.split("/").pop(),
          title: created.title,
          status: created.status,
          combinesWith: {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
          },
        };
      }
    } catch (e) {
      console.warn("[MasterDiscount] Could not auto-create Paired master discount:", e.message);
    }
  } else if (pairedMaster && pairedMaster.status !== "ACTIVE" && pairedMaster.nodeId) {
    // If merchant deactivated it in Shopify Admin, reactivate it automatically
    try {
      await admin.graphql(
        `#graphql
        mutation ReactivatePairedMaster($id: ID!) {
          discountAutomaticActivate(id: $id) {
            automaticDiscountNode {
              id
            }
            userErrors {
              message
            }
          }
        }`,
        { variables: { id: pairedMaster.nodeId } }
      );
      if (updatedPaired) updatedPaired.status = "ACTIVE";
    } catch (actErr) {
      console.warn("[MasterDiscount] Could not auto-reactivate Paired master discount:", actErr);
    }
  }

  if (!volumeMaster && volumeFunctionId) {
    try {
      const created = await createMasterVolumeDiscount(admin, volumeFunctionId, options.volumeCombinations);
      if (created) {
        updatedVolume = {
          nodeId: created.discountId,
          numericId: created.discountId.split("/").pop(),
          title: created.title,
          status: created.status,
          combinesWith: {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
          },
        };
      }
    } catch (e) {
      console.warn("[MasterDiscount] Could not auto-create Volume master discount:", e.message);
    }
  } else if (volumeMaster && volumeMaster.status !== "ACTIVE" && volumeMaster.nodeId) {
    // If merchant deactivated it in Shopify Admin, reactivate it automatically
    try {
      await admin.graphql(
        `#graphql
        mutation ReactivateVolumeMaster($id: ID!) {
          discountAutomaticActivate(id: $id) {
            automaticDiscountNode {
              id
            }
            userErrors {
              message
            }
          }
        }`,
        { variables: { id: volumeMaster.nodeId } }
      );
      if (updatedVolume) updatedVolume.status = "ACTIVE";
    } catch (actErr) {
      console.warn("[MasterDiscount] Could not auto-reactivate Volume master discount:", actErr);
    }
  }

  if (!bogoMaster && bogoFunctionId) {
    try {
      const created = await createMasterBogoDiscount(admin, bogoFunctionId, options.bogoCombinations);
      if (created) {
        updatedBogo = {
          nodeId: created.discountId,
          numericId: created.discountId.split("/").pop(),
          title: created.title,
          status: created.status,
          combinesWith: {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
          },
        };
      }
    } catch (e) {
      console.warn("[MasterDiscount] Could not auto-create BOGO master discount:", e.message);
    }
  } else if (bogoMaster && bogoMaster.status !== "ACTIVE" && bogoMaster.nodeId) {
    // If merchant deactivated it in Shopify Admin, reactivate it automatically
    try {
      await admin.graphql(
        `#graphql
        mutation ReactivateBogoMaster($id: ID!) {
          discountAutomaticActivate(id: $id) {
            automaticDiscountNode {
              id
            }
            userErrors {
              message
            }
          }
        }`,
        { variables: { id: bogoMaster.nodeId } }
      );
      if (updatedBogo) updatedBogo.status = "ACTIVE";
    } catch (actErr) {
      console.warn("[MasterDiscount] Could not auto-reactivate BOGO master discount:", actErr);
    }
  }

  // Clean up any separate Cart Goal Free Shipping master discount (consolidated into unified Cart Goal node)
  if (cartGoalShippingMaster?.nodeId) {
    try {
      await admin.graphql(
        `#graphql
        mutation DeleteSeparateCartGoalShippingMaster($id: ID!) {
          discountAutomaticDelete(id: $id) {
            deletedAutomaticDiscountId
          }
        }`,
        { variables: { id: cartGoalShippingMaster.nodeId } }
      );
      cartGoalShippingMaster = null;
    } catch (delErr) {
      console.warn("[MasterDiscount] Could not delete separate shipping master discount:", delErr.message);
    }
  }

  // Verify Cart Goal Master has BOTH PRODUCT and SHIPPING classes (recreate if obsolete or single-class)
  const cartGoalNeedsRecreation = Boolean(
    cartGoalMaster &&
    Array.isArray(cartGoalMaster.discountClasses) &&
    cartGoalMaster.discountClasses.length > 0 &&
    (!cartGoalMaster.discountClasses.includes("PRODUCT") || !cartGoalMaster.discountClasses.includes("SHIPPING"))
  );

  if (cartGoalNeedsRecreation && cartGoalMaster?.nodeId) {
    try {
      await admin.graphql(
        `#graphql
        mutation DeleteObsoleteCartGoalMaster($id: ID!) {
          discountAutomaticDelete(id: $id) {
            deletedAutomaticDiscountId
          }
        }`,
        { variables: { id: cartGoalMaster.nodeId } }
      );
      updatedCartGoal = null;
    } catch (delErr) {
      console.warn("[MasterDiscount] Could not delete obsolete cart goal discount:", delErr.message);
    }
  }

  if (!updatedCartGoal && cartGoalFunctionId) {
    try {
      const created = await createMasterCartGoalDiscount(admin, cartGoalFunctionId, options.cartGoalCombinations);
      if (created) {
        updatedCartGoal = {
          nodeId: created.discountId,
          numericId: created.discountId.split("/").pop(),
          title: created.title,
          status: created.status,
          discountClasses: ["PRODUCT", "SHIPPING"],
          combinesWith: {
            orderDiscounts: true,
            productDiscounts: true,
            shippingDiscounts: true,
          },
        };
      }
    } catch (e) {
      console.warn("[MasterDiscount] Could not auto-create Cart Goal master discount:", e.message);
    }
  } else if (updatedCartGoal && updatedCartGoal.status !== "ACTIVE" && updatedCartGoal.nodeId) {
    try {
      await admin.graphql(
        `#graphql
        mutation ReactivateCartGoalMaster($id: ID!) {
          discountAutomaticActivate(id: $id) {
            automaticDiscountNode {
              id
            }
            userErrors {
              message
            }
          }
        }`,
        { variables: { id: updatedCartGoal.nodeId } }
      );
      if (updatedCartGoal) updatedCartGoal.status = "ACTIVE";
    } catch (actErr) {
      console.warn("[MasterDiscount] Could not auto-reactivate Cart Goal master discount:", actErr);
    }
  }

  if (!updatedMixMatch && mixMatchFunctionId) {
    try {
      const created = await createMasterMixMatchDiscount(admin, mixMatchFunctionId, options.mixMatchCombinations);
      if (created) {
        updatedMixMatch = {
          nodeId: created.discountId,
          numericId: created.discountId.split("/").pop(),
          title: created.title,
          status: created.status,
          discountClasses: ["PRODUCT"],
          combinesWith: {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
          },
        };
      }
    } catch (e) {
      console.warn("[MasterDiscount] Could not auto-create Mix & Match master discount:", e.message);
    }
  } else if (updatedMixMatch && updatedMixMatch.status !== "ACTIVE" && updatedMixMatch.nodeId) {
    try {
      await admin.graphql(
        `#graphql
        mutation ReactivateMixMatchMaster($id: ID!) {
          discountAutomaticActivate(id: $id) {
            automaticDiscountNode {
              id
            }
            userErrors {
              message
            }
          }
        }`,
        { variables: { id: updatedMixMatch.nodeId } }
      );
      if (updatedMixMatch) updatedMixMatch.status = "ACTIVE";
    } catch (actErr) {
      console.warn("[MasterDiscount] Could not auto-reactivate Mix & Match master discount:", actErr);
    }
  }

  if (!updatedProductDiscount && productDiscountFunctionId) {
    try {
      const created = await createMasterProductDiscount(admin, productDiscountFunctionId, options.productDiscountCombinations);
      if (created) {
        updatedProductDiscount = {
          nodeId: created.discountId,
          numericId: created.discountId.split("/").pop(),
          title: created.title,
          status: created.status,
          discountClasses: ["PRODUCT"],
          combinesWith: {
            orderDiscounts: true,
            productDiscounts: false,
            shippingDiscounts: true,
          },
        };
      }
    } catch (e) {
      console.warn("[MasterDiscount] Could not auto-create Product Discount master discount:", e.message);
    }
  } else if (updatedProductDiscount && updatedProductDiscount.status !== "ACTIVE" && updatedProductDiscount.nodeId) {
    try {
      await admin.graphql(
        `#graphql
        mutation ReactivateProductDiscountMaster($id: ID!) {
          discountAutomaticActivate(id: $id) {
            automaticDiscountNode {
              id
            }
            userErrors {
              message
            }
          }
        }`,
        { variables: { id: updatedProductDiscount.nodeId } }
      );
      if (updatedProductDiscount) updatedProductDiscount.status = "ACTIVE";
    } catch (actErr) {
      console.warn("[MasterDiscount] Could not auto-reactivate Product Discount master discount:", actErr);
    }
  }

  return {
    selectedMaster: updatedSelected,
    pairedMaster: updatedPaired,
    volumeMaster: updatedVolume,
    bogoMaster: updatedBogo,
    cartGoalMaster: updatedCartGoal,
    mixMatchMaster: updatedMixMatch,
    productDiscountMaster: updatedProductDiscount,
  };
}

/**
 * Updates combination rules on a master discount node.
 * Tries the exact nodeId first, falling back to DiscountAutomaticNode and DiscountNode GIDs.
 */
export async function updateMasterDiscountCombinations(admin, nodeId, combinations, title = null) {
  const mutation = `#graphql
    mutation UpdateMasterDiscountCombinations($id: ID!, $automaticAppDiscount: DiscountAutomaticAppInput!) {
      discountAutomaticAppUpdate(id: $id, automaticAppDiscount: $automaticAppDiscount) {
        automaticAppDiscount {
          discountId
          title
          status
          combinesWith {
            orderDiscounts
            productDiscounts
            shippingDiscounts
          }
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const numericId = String(nodeId).split("/").pop();
  const idCandidates = [
    nodeId,
    `gid://shopify/DiscountAutomaticNode/${numericId}`,
    `gid://shopify/DiscountNode/${numericId}`,
  ].filter(Boolean);

  const input = {
    combinesWith: {
      orderDiscounts: Boolean(combinations.orderDiscounts),
      productDiscounts: Boolean(combinations.productDiscounts),
      shippingDiscounts: Boolean(combinations.shippingDiscounts),
    },
  };
  if (title) {
    input.title = title;
  }

  let lastError = null;
  for (const candidateId of [...new Set(idCandidates)]) {
    try {
      const res = await admin.graphql(mutation, {
        variables: {
          id: candidateId,
          automaticAppDiscount: input,
        },
      });

      const json = await res.json();
      const userErrors = json.data?.discountAutomaticAppUpdate?.userErrors || [];
      if (userErrors.length === 0 && json.data?.discountAutomaticAppUpdate?.automaticAppDiscount) {
        return json.data.discountAutomaticAppUpdate.automaticAppDiscount;
      }
      if (userErrors.length > 0) {
        lastError = new Error(userErrors.map((e) => e.message).join(", "));
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error(`Failed to update combinations for master discount ID ${nodeId}`);
}

/**
 * Updates combinations across ALL 5 Master Discounts in Shopify Admin:
 * 1. StackUp Selected Products
 * 2. StackUp Paired Products
 * 3. StackUp Volume Discounts
 * 4. StackUp BOGO & Buy X Get Y
 * 5. StackUp Cart Goal (PRODUCT + SHIPPING)
 */
export async function updateAllMasterDiscountCombinations(admin, combinations) {
  const {
    selectedMaster,
    pairedMaster,
    volumeMaster,
    bogoMaster,
    cartGoalMaster,
    cartGoalShippingMaster,
    mixMatchMaster,
    productDiscountMaster,
  } = await getMasterDiscountsStatus(admin);

  const targets = [
    { master: selectedMaster, title: MASTER_SELECTED_TITLE },
    { master: pairedMaster, title: MASTER_PAIRED_TITLE },
    { master: volumeMaster, title: MASTER_VOLUME_TITLE },
    { master: bogoMaster, title: MASTER_BOGO_TITLE },
    { master: cartGoalMaster, title: MASTER_CART_GOAL_TITLE },
    { master: cartGoalShippingMaster, title: MASTER_CART_GOAL_SHIPPING_TITLE },
    { master: mixMatchMaster, title: MASTER_MIX_MATCH_TITLE },
    { master: productDiscountMaster, title: MASTER_PRODUCT_DISCOUNT_TITLE },
  ];

  const results = [];
  const errors = [];

  for (const { master, title } of targets) {
    if (master?.nodeId) {
      try {
        const updated = await updateMasterDiscountCombinations(
          admin,
          master.nodeId,
          combinations,
          master.title || title
        );
        results.push(updated);
      } catch (err) {
        console.warn(`[MasterDiscount] Failed updating combinations for ${master.title || title}:`, err.message);
        errors.push(`${master.title || title}: ${err.message}`);
      }
    }
  }

  return { results, errors };
}

/**
 * Cleans up old individual discounts created by previous versions of the app,
 * keeping ONLY the Master Discounts.
 */
export async function cleanupLegacyDiscounts(admin) {
  try {
    const { selectedFunctionId, pairedFunctionId, volumeFunctionId, bogoFunctionId, cartGoalFunctionId, mixMatchFunctionId, productDiscountFunctionId } = await getInstalledFunctionIds(admin);
    const targetFunctionIds = new Set();
    [selectedFunctionId, pairedFunctionId, volumeFunctionId, bogoFunctionId, cartGoalFunctionId, mixMatchFunctionId, productDiscountFunctionId].filter(Boolean).forEach((id) => {
      targetFunctionIds.add(id);
      targetFunctionIds.add(String(id).replace("gid://shopify/ShopifyFunction/", "").trim());
    });

    const res = await admin.graphql(
      `#graphql
      query GetAllDiscountsForCleanup {
        discountNodes(first: 100) {
          nodes {
            id
            discount {
              __typename
              ... on DiscountAutomaticApp {
                title
                appDiscountType {
                  functionId
                }
              }
            }
          }
        }
      }`
    );
    const json = await res.json();
    const nodes = json.data?.discountNodes?.nodes || [];

    const deletedIds = [];
    for (const node of nodes) {
      const disc = node.discount;
      if (!disc || disc.__typename !== "DiscountAutomaticApp") continue;

      const title = disc.title || "";
      const isMaster =
        title === MASTER_SELECTED_TITLE ||
        title === MASTER_PAIRED_TITLE ||
        title === MASTER_VOLUME_TITLE ||
        title === MASTER_BOGO_TITLE ||
        title === MASTER_CART_GOAL_TITLE ||
        title === MASTER_CART_GOAL_SHIPPING_TITLE ||
        title === MASTER_MIX_MATCH_TITLE ||
        title === MASTER_PRODUCT_DISCOUNT_TITLE;

      if (isMaster) continue; // Keep Master discounts safe!

      const rawFnId = disc.appDiscountType?.functionId;
      const cleanFnId = rawFnId ? String(rawFnId).replace("gid://shopify/ShopifyFunction/", "").trim() : "";
      const isOurAppFunction = Boolean(
        (rawFnId && targetFunctionIds.has(rawFnId)) ||
        (cleanFnId && targetFunctionIds.has(cleanFnId))
      );
      const isStackUpTitle =
        title.toLowerCase().includes("stackup") ||
        title.toLowerCase().includes("stack-up");

      if (isOurAppFunction || isStackUpTitle) {
        try {
          await admin.graphql(
            `#graphql
            mutation DeleteLegacyDiscount($id: ID!) {
              discountAutomaticDelete(id: $id) {
                deletedAutomaticDiscountId
              }
            }`,
            { variables: { id: node.id } }
          );
          deletedIds.push(node.id);
        } catch (delErr) {
          console.warn(`[MasterDiscount] Could not delete legacy discount ${node.id}:`, delErr);
        }
      }
    }

    return { deletedCount: deletedIds.length, deletedIds };
  } catch (err) {
    console.error("[MasterDiscount] Error cleaning up legacy discounts:", err);
    return { deletedCount: 0, deletedIds: [] };
  }
}

/**
 * Shared helper that updates a Master Automatic Discount's `$app:discount.function_configuration`
 * metafield with the deduplicated list of active Collection GIDs so `inCollections($collectionIds)`
 * works natively in Shopify Functions.
 */
async function syncMasterFunctionCollectionIds(admin, { masterKey, label, collectionIds = [] }) {
  if (!admin) return { success: false, error: "Missing Shopify admin client" };

  try {
    const statusMap = await getMasterDiscountsStatus(admin);
    let master = statusMap?.[masterKey] || null;
    if (!master?.nodeId) {
      const ensured = await ensureMasterDiscounts(admin);
      master = ensured?.[masterKey] || null;
    }
    if (!master?.nodeId) {
      console.warn(`[MasterDiscount] ${label} Master Discount node not found.`);
      return {
        success: false,
        error: `${label} automatic discount wasn't found in Shopify. Go to Settings and click Sync discounts, then try again.`,
      };
    }

    const normalizedCollectionIds = Array.from(
      new Set(
        (Array.isArray(collectionIds) ? collectionIds : [])
          .map((id) => {
            const raw = String(id || "").trim();
            if (!raw) return "";
            return raw.startsWith("gid://") ? raw : `gid://shopify/Collection/${raw.split("/").pop()}`;
          })
          .filter(Boolean)
      )
    );

    const payloadJson = JSON.stringify({
      isMaster: true,
      collectionIds: normalizedCollectionIds,
    });

    if (Buffer.byteLength(payloadJson, "utf8") > 10000) {
      return {
        success: false,
        error: `Too many collections are selected across your active ${label} offers. Please remove a few collections and try again.`,
      };
    }

    const numericId = String(master.nodeId).split("/").pop();
    const ownerCandidates = Array.from(
      new Set([
        master.nodeId,
        numericId ? `gid://shopify/DiscountAutomaticNode/${numericId}` : "",
        numericId ? `gid://shopify/DiscountNode/${numericId}` : "",
      ].filter(Boolean))
    );

    const mutation = `#graphql
      mutation SetMasterDiscountFunctionConfig($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields {
            id
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

    let lastError = null;
    for (const ownerId of ownerCandidates) {
      try {
        const res = await admin.graphql(mutation, {
          variables: {
            metafields: [
              {
                ownerId,
                namespace: "$app:discount",
                key: "function_configuration",
                type: "json",
                value: payloadJson,
              },
            ],
          },
        });
        if (!res.ok) {
          lastError = `HTTP ${res.status}`;
          continue;
        }
        const json = await res.json();
        if (Array.isArray(json?.errors) && json.errors.length > 0) {
          lastError = json.errors.map((e) => e?.message || String(e)).join("; ");
          continue;
        }
        const userErrors = json?.data?.metafieldsSet?.userErrors || [];
        if (userErrors.length === 0) {
          return { success: true };
        }
        lastError = userErrors.map((u) => u.message).join("; ");
      } catch (innerErr) {
        lastError = innerErr?.message || String(innerErr);
      }
    }

    console.error(`[MasterDiscount] Failed updating ${label} master config:`, lastError);
    return {
      success: false,
      error: `Could not update the ${label} discount in Shopify right now. Please try again or click Sync discounts in Settings.`,
    };
  } catch (err) {
    console.error(`[MasterDiscount] Error updating ${label} function config:`, err);
    return {
      success: false,
      error: `Could not update the ${label} discount in Shopify right now. Please try again.`,
    };
  }
}

export async function updateMixMatchMasterFunctionConfig(admin, collectionIds = []) {
  return syncMasterFunctionCollectionIds(admin, {
    masterKey: "mixMatchMaster",
    label: "Mix & Match",
    collectionIds,
  });
}

export async function updateCartGoalMasterFunctionConfig(admin, collectionIds = []) {
  return syncMasterFunctionCollectionIds(admin, {
    masterKey: "cartGoalMaster",
    label: "Cart Goal",
    collectionIds,
  });
}
