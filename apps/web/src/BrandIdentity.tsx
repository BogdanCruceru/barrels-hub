import { brand } from "./brand";

export function LoginBrand(): React.JSX.Element {
  return (
    <div className="login-brand">
      <img className="login-logo" src={brand.logo.src} alt={brand.logo.alt} />
      {brand.brandLine ? <p>{brand.brandLine}</p> : null}
    </div>
  );
}
