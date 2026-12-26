import { createFileRoute } from '@tanstack/react-router';
import { HostDesk, TABS, type Tab } from '~/components/porch/host-desk';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/dashboard/hosts')({
  validateSearch: (s: Record<string, unknown>): { tab?: Tab } =>
    TABS.includes(s.tab as Tab) ? { tab: s.tab as Tab } : {},
  head: () => seo({ title: 'Host desk', noindex: true }),
  component: function Hosts() {
    const { tab = 'reports' } = Route.useSearch();
    const navigate = Route.useNavigate();
    return <HostDesk tab={tab} onTab={(next) => void navigate({ search: { tab: next }, replace: true })} />;
  }
});
