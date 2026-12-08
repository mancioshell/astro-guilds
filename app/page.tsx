import App from "../client/src/App.js";

interface PageProps {
  searchParams: Promise<{ room?: string | string[] }>;
}

export default async function Page({ searchParams }: PageProps) {
  const { room } = await searchParams;
  return <App invite={typeof room === "string" ? room : ""} />;
}
