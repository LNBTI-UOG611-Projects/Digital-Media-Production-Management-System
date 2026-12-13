import { Suspense } from "react";
import Link from "next/link";
import { formatPrice, getAddOns, getPackages, type AddOn, type Package } from "@/lib/public";

export default function Packages() {
  return (
    <section id="packages" className="bg-[#F2C38F]/25 py-20">
      <div className="mx-auto max-w-6xl px-5">
        <h2 className="font-serif text-3xl font-bold text-[#701512]">Packages</h2>
        <p className="mt-2 max-w-lg text-[#74645D]">Pick a starting point and add extras to fit your project.</p>
        <Suspense fallback={<PackagesSkeleton />}>
          <PackageList />
        </Suspense>
      </div>
    </section>
  );
}

async function PackageList() {
  let packages: Package[];
  let addons: AddOn[];
  try {
    [packages, addons] = await Promise.all([getPackages(), getAddOns()]);
  } catch {
    return <p className="mt-8 text-[#74645D]">Packages could not be loaded right now. Please try again later.</p>;
  }
  if (packages.length === 0) {
    return <p className="mt-8 text-[#74645D]">No packages are available yet. Send us an enquiry and we will quote for you.</p>;
  }

  return (
    <>
      <div className="mt-8 grid gap-5 md:grid-cols-3">
        {packages.map((p) => (
          <div key={p.id} className="flex flex-col rounded-xl border border-[#E8DCD1] bg-white p-6 hover:border-[#C58A4A]">
            <h3 className="font-semibold text-[#171313]">{p.name}</h3>
            <p className="mt-2 text-xs uppercase tracking-wide text-[#74645D]">From</p>
            <p className="mb-2 font-serif text-3xl font-bold text-[#701512]">{formatPrice(p.base_price)}</p>
            <ul className="mb-5 space-y-1 text-sm text-[#74645D]">
              <li>
                ✓ {p.revision_limit} revision {p.revision_limit === 1 ? "round" : "rounds"}
              </li>
              <li>✓ Online proofing and project tracking</li>
            </ul>
            <Link
              href={`/client/requests/new?package=${p.id}`}
              className="mt-auto inline-block self-start rounded-lg bg-[#701512] px-5 py-2 text-sm font-semibold text-white hover:bg-[#4A2522]"
            >
              Choose {p.name}
            </Link>
          </div>
        ))}
      </div>

      {addons.length > 0 && (
        <div className="mt-10">
          <h3 className="font-semibold text-[#171313]">Add-ons</h3>
          <ul className="mt-3 flex flex-wrap gap-3">
            {addons.map((a) => (
              <li key={a.id} className="rounded-full border border-[#E8DCD1] bg-white px-4 py-1.5 text-sm text-[#74645D]">
                {a.name} <span className="font-semibold text-[#701512]">+{formatPrice(a.price)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

function PackagesSkeleton() {
  return (
    <div className="mt-8 grid gap-5 md:grid-cols-3" aria-busy="true" aria-label="Loading packages">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-56 animate-pulse rounded-xl border border-[#E8DCD1] bg-white" />
      ))}
    </div>
  );
}
