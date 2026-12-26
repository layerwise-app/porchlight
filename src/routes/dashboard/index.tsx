import { createFileRoute } from '@tanstack/react-router';
import { Home } from '~/components/porch/home';

export const Route = createFileRoute('/dashboard/')({ component: Home });
