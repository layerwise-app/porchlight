import { createFileRoute } from '@tanstack/react-router';
import { Join } from '~/components/porch/join';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/join/')({
  head: () => seo({ title: 'Join', noindex: true }),
  component: () => <Join token='' />
});
