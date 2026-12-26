import { Link, useNavigate } from '@tanstack/react-router';
import { createContext, use, type ComponentProps } from 'react';

/** The same screens live under /dashboard, and under /demo with the sample. */
export type Base = '/dashboard' | '/demo';
export const BaseContext = createContext<Base>('/dashboard');

type Page = 'you' | 'saved' | 'search';
type A = Omit<ComponentProps<'a'>, 'href'>;

export function RoomLink({ room, m, answer, ...rest }: A & { room: string; m?: string; answer?: boolean }) {
  const base = use(BaseContext);
  return (
    <Link
      {...rest}
      preload={false}
      to={`${base}/$room` as '/demo/$room'}
      params={{ room }}
      search={{ ...(m ? { m } : {}), ...(answer ? { answer } : {}) }}
    />
  );
}

export function PageLink({ page, ...rest }: A & { page?: Page }) {
  const base = use(BaseContext);
  return <Link {...rest} preload={false} to={(page ? `${base}/${page}` : base) as '/demo'} />;
}

export function usePlaces() {
  const base = use(BaseContext);
  const navigate = useNavigate();
  return {
    base,
    toRoom: (room: string, m?: string) =>
      navigate({ to: `${base}/$room` as '/demo/$room', params: { room }, search: m ? { m } : {} }),
    toPage: (page?: Page) => navigate({ to: (page ? `${base}/${page}` : base) as '/demo' }),
    linkTo: (room: string, m: string) =>
      `${window.location.origin}${base}/${encodeURIComponent(room)}?m=${encodeURIComponent(m)}`
  };
}
