import { createFileRoute } from '@tanstack/react-router';
import { RoomPage } from '~/components/room/room-page';
import { sampleName, sampleRooms } from '~/demo/sample';
import { roomSearch } from '~/shared/search';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/demo/$room')({
  validateSearch: roomSearch,
  head: ({ params }) =>
    seo({
      title: `${sampleRooms.find((r) => r.slug === params.room)?.name ?? 'A conversation'}, ${sampleName}`,
      noindex: true
    }),
  component: function Room() {
    const { room } = Route.useParams();
    const { m, answer } = Route.useSearch();
    return <RoomPage key={room} slug={room} m={m} answer={answer} />;
  }
});
