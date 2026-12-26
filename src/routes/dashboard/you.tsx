import { createFileRoute } from '@tanstack/react-router';
import { YouPage } from '~/components/porch/pages';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/dashboard/you')({
  head: () => seo({ title: 'You', noindex: true }),
  component: YouPage
});
