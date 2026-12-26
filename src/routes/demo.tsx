import { ClientOnly, createFileRoute, Outlet, useMatchRoute, useParams } from '@tanstack/react-router';
import { App, Loading } from '~/components/porch/app';
import { createSample } from '~/demo/backend';
import { sampleName } from '~/demo/sample';
import { seo } from '~/utils/seo';

/** The sample community. It lives in this page and asks the server nothing. */
export const Route = createFileRoute('/demo')({
  head: () =>
    seo({
      title: `${sampleName}, a sample Porchlight community`,
      description: 'Walk down a made-up street in Duluth: 9 rooms, 64 neighbors, and 5 weeks of talk. Nothing you do is saved.',
      path: '/demo'
    }),
  component: Demo
});

function Demo() {
  const { room } = useParams({ strict: false });
  const home = Boolean(useMatchRoute()({ to: '/demo' }));
  return (
    <ClientOnly fallback={<Loading />}>
      <App make={createSample} base='/demo' room={room} home={home}><Outlet /></App>
    </ClientOnly>
  );
}
