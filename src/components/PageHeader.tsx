type Props = {
  title: string;
  blurb?: string;
  meta?: string;
};

/** Compact page title row - no stacked eyebrow + giant heading + empty right gap. */
export function PageHeader({ title, blurb, meta }: Props) {
  return (
    <header className="mb-page-head">
      <div className="mb-page-head-main">
        <h1 className="mb-page-title">{title}</h1>
        {blurb ? <p className="mb-page-blurb">{blurb}</p> : null}
      </div>
      {meta ? <p className="mb-page-meta mb-mono">{meta}</p> : null}
    </header>
  );
}
