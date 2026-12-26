import { createFileRoute } from '@tanstack/react-router';
import { SavedPage } from '~/components/porch/pages';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/demo/saved')({
  head: () => seo({ title: 'Saved for later', noindex: true }),
  component: SavedPage
});
