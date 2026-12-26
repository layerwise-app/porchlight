import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Doorstep } from '~/components/porch/app';
import { Button } from '~/components/ui/button';

export function NotFound({ children }: { children?: ReactNode }) {
  return (
    <Doorstep title='No house at this address' house='tower'>
      {children ?? <p>The page was moved, or the link has a typo.</p>}
      <Button asChild size='lg'><Link to='/'>Go to the front page</Link></Button>
    </Doorstep>
  );
}
