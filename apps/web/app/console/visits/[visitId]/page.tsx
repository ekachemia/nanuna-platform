import { VisitTab } from "./visit-tab";

/**
 * Visit Tab route — /console/visits/:visitId (us_open_visit; app_map Visit Tab canonical ★,
 * role: reception_admin/admin). This story renders only the freshly-opened (empty) state and the
 * landing transition onto it (ux UX-D1); posting/void/close are sibling stories. The tab is reached
 * from the Today / Arrivals "Open visit" action, which hands off the just-opened VisitDto.
 */
export default function VisitTabPage({ params }: { params: { visitId: string } }) {
  const visitId = decodeURIComponent(params.visitId ?? "");
  return (
    <main
      style={{
        maxWidth: 960,
        margin: "0 auto",
        padding: "var(--space-48) var(--space-24)",
      }}
    >
      <VisitTab visitId={visitId} />
    </main>
  );
}
