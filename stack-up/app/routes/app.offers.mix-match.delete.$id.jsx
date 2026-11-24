import { redirect } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  removeMixMatchMetafieldFromProducts,
  syncAllActiveMixMatchOffersToShopMetafield,
  getMixMatchConfiguration,
} from "../utils/mixMatchMetafields.server";

export const loader = async ({ request, params }) => {
  const { session } = await authenticate.admin(request);
  const shop = session?.shop || "";
  const { id: numericId } = params;

  if (!numericId) {
    return redirect("/app/offers");
  }

  const cleanShop = shop.replace(".myshopify.com", "");
  const offer = await prisma.offer.findFirst({
    where: {
      type: "MIX_MATCH",
      AND: [
        {
          OR: [
            { shop },
            { shop: cleanShop },
            { shop: `${cleanShop}.myshopify.com` },
          ],
        },
        {
          OR: [
            { numericId },
            { id: numericId },
            { discountId: `gid://shopify/MixMatchOffer/${numericId}` },
          ],
        },
      ],
    },
  });

  if (!offer) {
    return redirect("/app/offers");
  }

  return { offer };
};

export const action = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);
  const { id: numericId } = params;
  const shop = session?.shop || "";
  const cleanShop = shop.replace(".myshopify.com", "");

  if (!numericId) {
    return redirect("/app/offers");
  }

  try {
    const whereClause = {
      type: "MIX_MATCH",
      AND: [
        {
          OR: [
            { shop },
            { shop: cleanShop },
            { shop: `${cleanShop}.myshopify.com` },
          ],
        },
        {
          OR: [
            { numericId },
            { id: numericId },
            { discountId: `gid://shopify/MixMatchOffer/${numericId}` },
          ],
        },
      ],
    };

    const offerToDelete = await prisma.offer.findFirst({ where: whereClause });
    if (offerToDelete) {
      const cfg = getMixMatchConfiguration(offerToDelete);
      const pids = [];
      (cfg.eligibleProducts || []).forEach((p) => pids.push(p?.id || p));
      (cfg.targetProducts || []).forEach((p) => pids.push(p?.id || p));
      if (pids.length > 0) {
        await removeMixMatchMetafieldFromProducts(admin, pids);
      }
      await prisma.offer.delete({ where: { id: offerToDelete.id } });
    }

    const syncRes = await syncAllActiveMixMatchOffersToShopMetafield(admin);
    if (!syncRes.success) {
      console.warn("[MixMatchDelete:Action] Sync warning after delete:", syncRes.error);
    }
    return redirect("/app/offers?deleted=true");
  } catch (err) {
    console.error("[MixMatchDelete:Action] Error deleting offer:", err);
    return redirect("/app/offers");
  }
};

export default function MixMatchDelete() {
  return null;
}

