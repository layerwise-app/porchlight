import { createFileRoute } from '@tanstack/react-router';
import { Join } from '~/components/porch/join';
import { config } from '~/porchlight.config';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/join/$token')({
  head: () => ({
    ...seo({ title: `You are invited to ${config.community.name}`, noindex: true }),
    // The link is a key, so no other site is told about it.
    meta: [
      ...seo({ title: `You are invited to ${config.community.name}`, noindex: true }).meta,
      { name: 'referrer', content: 'no-referrer' }
    ]
  }),
  component: () => <Join token={Route.useParams().token} />
});
