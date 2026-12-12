import { useLanguage } from '../utils/i18n';

const contentId = 'contenido-principal';

export function SkipToContent() {
  const { tx } = useLanguage();
  return <a className="skip-link" href={`#${contentId}`} onClick={event => {
    const main = document.getElementById(contentId);
    if (!main) return;
    event.preventDefault();
    main.focus();
  }}>{tx('Saltar al contenido principal', 'Skip to main content')}</a>;
}
