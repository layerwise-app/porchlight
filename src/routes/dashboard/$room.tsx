import { createFileRoute } from '@tanstack/react-router';
import { RoomPage } from '~/components/room/room-page';
import { config } from '~/porchlight.config';
import { roomSearch } from '~/shared/search';
import { seo } from '~/utils/seo';

export const Route = createFileRoute('/dashboard/$room')({
  validateSearch: roomSearch,
  head: () => seo({ title: config.community.name, noindex: true }),
  component: function Room() {
    const { room } = Route.useParams();
    const { m, answer } = Route.useSearch();
    return <RoomPage key={room} slug={room} m={m} answer={answer} />;
  }
});
