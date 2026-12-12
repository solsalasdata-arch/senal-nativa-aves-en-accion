const contentId = 'contenido-principal';

export function SkipToContent({ label = 'Saltar al contenido principal' }: { label?: string }) {
  return <a className="skip-link" href={`#${contentId}`} onClick={event => {
    const main = document.getElementById(contentId);
    if (!main) return;
    event.preventDefault();
    main.focus();
  }}>{label}</a>;
}
