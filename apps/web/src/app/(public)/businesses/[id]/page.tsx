'use client';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { Hash, Rating, ReputationStats, VerifiedBadge } from '@/components/common';
import { ProductCard } from '@/components/product-card';
import { Card, DefinitionList, EmptyState, PageHeader, QueryState } from '@/components/ui';
import { api, type Business, type Product, type Reputation } from '@/lib/api';
import { countryName, date, label } from '@/lib/format';
import { useAppConfig } from '@/lib/hooks';

type Profile = Business & { products: Omit<Product, 'business'>[]; reputation: Reputation };

export default function BusinessPage() {
  const { id } = useParams<{ id: string }>();
  const { data: config } = useAppConfig();
  const business = useQuery({ queryKey: ['business', id], queryFn: () => api.get<Profile>(`/businesses/${id}`) });
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <QueryState query={business}>
        {(b) => (
          <div className="space-y-6">
            <PageHeader title={b.name} description={b.description} action={<VerifiedBadge status={b.status} />} />
            <Card title="Track record" action={<Rating reputation={b.reputation} />}>
              <ReputationStats reputation={b.reputation} />
            </Card>
            <Card title="Profile">
              <DefinitionList
                items={[
                  ['Type', b.type === 'BOTH' ? 'Buyer and supplier' : label(b.type)],
                  ['Location', [b.city, countryName(b.country)].filter(Boolean).join(', ')],
                  ['Member since', date(b.createdAt)],
                  ['Wallet', <Hash key="w" value={b.owner.address} />],
                  ...(b.website
                    ? [
                        [
                          'Website',
                          <a key="u" className="text-[#93bbfd] underline" href={b.website} rel="noreferrer nofollow" target="_blank">
                            {b.website}
                          </a>,
                        ] as [string, React.ReactNode],
                      ]
                    : []),
                ]}
              />
            </Card>
            <h2 className="text-xl font-semibold">Products</h2>
            {b.products.length === 0 ? (
              <EmptyState title="No active listings" />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {config && b.products.map((p) => <ProductCard key={p.id} product={{ ...p, business: b }} token={config.token} />)}
              </div>
            )}
          </div>
        )}
      </QueryState>
    </main>
  );
}
