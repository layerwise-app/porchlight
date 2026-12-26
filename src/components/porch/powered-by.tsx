/** The badge in the footer of public pages, for light and dark backgrounds. */
export const PoweredBy = () => (
  <a href='https://layerwise.app' target='_blank' rel='noopener' className='inline-block shrink-0 rounded'>
    <img src='https://layerwise.app/powered-by.png' alt='Powered by Layerwise' width={174} height={28} loading='lazy' className='h-7 w-[174px] dark:hidden' />
    <img src='https://layerwise.app/powered-by-dark.png' alt='Powered by Layerwise' width={174} height={28} loading='lazy' className='hidden h-7 w-[174px] dark:block' />
  </a>
);
