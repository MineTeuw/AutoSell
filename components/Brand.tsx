export { DiscordIcon } from "./CoinIcon";

export function Logo({ withTag = true, href = "/" }: { withTag?: boolean; href?: string }) {
  return (
    <a href={href} className="brand" aria-label="Ender's AutoSell — home">
      <span className="brand-mark" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/ender-autosell.webp" alt="" width={36} height={36} decoding="async" />
      </span>
      <span className="brand-copy">
        <span className="brand-name">Ender&apos;s AutoSell</span>
        {withTag ? <span className="brand-tag">DonutSMP</span> : null}
      </span>
    </a>
  );
}
