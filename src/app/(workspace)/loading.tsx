export default function Loading() {
  return <div className="stack" role="status" aria-label="Loading workspace">
    <div className="skeleton skeleton-heading"/>
    <div className="metric-grid">{Array.from({ length: 4 }, (_, index) => <div className="skeleton skeleton-card" key={index}/>)}</div>
    <div className="skeleton skeleton-body"/>
  </div>;
}
