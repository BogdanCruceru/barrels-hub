import { commercial } from "./commercial/entry";
import { brand } from "./brand";

export function LoginBrand(): React.JSX.Element {
  return (
    <div className="login-brand">
      {brand.id === "report-track" && commercial ? <commercial.Identity className="login-logo" /> : <img className="login-logo" src={brand.logo.src} alt={brand.logo.alt} />}
      {brand.id === "report-track" && <span>{brand.productName}</span>}
      {brand.brandLine ? <p>{brand.brandLine}</p> : null}
    </div>
  );
}
