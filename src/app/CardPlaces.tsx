"use client";

import { useState } from "react";
import type { Row } from "@/lib/where";
import { CakeMenuOf } from "./CakeShop";
import NearbyCakes from "./NearbyCakes";
import NearestBranches from "./NearestBranches";

/** 卡片展開後跟「地點」有關的：最近分店、餐廳可以找附近蛋糕、甜點品牌直接列招牌和價格 */
export default function CardPlaces({ slug, brand, sweet, meal }: { slug: string; brand: string; /** 甜點、烘焙 */ sweet: boolean; /** 餐廳（要另外買蛋糕的） */ meal: boolean }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<Row | null>(null);
  return (
    <>
      <NearestBranches
        slug={slug}
        brand={brand}
        sweet={sweet}
        cakeAt={open ? at : null}
        onCake={meal ? (r) => {
          setAt(r);
          setOpen(true);
        } : undefined}
      />
      {meal && <NearbyCakes slug={slug} brand={brand} open={open} onOpen={setOpen} at={at} onAt={setAt} />}
      {!meal && <CakeMenuOf slug={slug} />}
    </>
  );
}
