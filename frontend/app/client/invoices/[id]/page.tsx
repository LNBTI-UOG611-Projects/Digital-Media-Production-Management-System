import InvoiceView from "./InvoiceView";

export const metadata = { title: "Invoice | Lova Studio" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InvoiceView id={Number(id)} />;
}
