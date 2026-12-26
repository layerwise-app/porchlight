import { createFileRoute } from '@tanstack/react-router';
import { askedFrom, SearchPage } from '~/components/porch/pages';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/dashboard/search')({
  validateSearch: askedFrom,
  head: () => seo({ title: 'Search', noindex: true }),
  component: () => <SearchPage asked={Route.useSearch()} />
});
