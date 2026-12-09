import { GuardApp } from "./components/GuardApp";

export const dynamic = "force-dynamic";

export default function Page() {
  const apiBase = process.env.WEIR_APP === "1" ? "/api/weir" : "/api/guard";
  return <GuardApp apiBase={apiBase} />;
}