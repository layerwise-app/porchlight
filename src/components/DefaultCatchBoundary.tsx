import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { Doorstep } from '~/components/porch/app';
import { Button } from '~/components/ui/button';

export function DefaultCatchBoundary({ error }: ErrorComponentProps) {
  const router = useRouter();
  console.error(error);
  return (
    <Doorstep title='Something broke on our side' house='workshop'>
      <p>What you wrote and did not send is still kept in this browser.</p>
      <Button size='lg' onClick={() => void router.invalidate()}>Try again</Button>
    </Doorstep>
  );
}
