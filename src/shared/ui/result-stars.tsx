import { Star } from "reicon-react";

export function Stars({ count }: { count: number }) {
  return (
    <div className="foodle-stars" role="img" aria-label={"별 3개 중 " + count + "개"}>
      {[1, 2, 3].map((value) => <Star weight="Filled" key={value} data-earned={value <= count} aria-hidden="true" />)}
    </div>
  );
}
