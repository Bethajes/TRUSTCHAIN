'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ProductCard } from '@/components/product-card';
import { EmptyState, Field, Input, PageHeader, Pagination, QueryState, Select } from '@/components/ui';
import { api, query, type Page, type Product } from '@/lib/api';
import { CATEGORIES } from '@/lib/options';
import { label } from '@/lib/format';
import { useAppConfig } from '@/lib/hooks';

function Discover() {
  const [filter, setFilter] = useState({ search: '', category: '', verified: '', sort: 'newest', page: 1 });
  const set = (patch: Partial<typeof filter>) => setFilter((f) => ({ ...f, page: 1, ...patch }));
  const config = useAppConfig();
  const products = useQuery({
    queryKey: ['products', filter],
    queryFn: () => api.get<Page<Product>>(`/products${query({ ...filter, pageSize: 12 })}`),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <PageHeader title="Products" description="Listings from exporters and growers. Open one to request a trade." />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Search">
          {(id) => (
            <Input
              id={id}
              type="search"
              placeholder="Product, origin or supplier"
              value={filter.search}
              onChange={(e) => set({ search: e.target.value })}
            />
          )}
        </Field>
        <Field label="Category">
          {(id) => (
            <Select id={id} value={filter.category} onChange={(e) => set({ category: e.target.value })}>
              <option value="">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {label(c)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Suppliers">
          {(id) => (
            <Select id={id} value={filter.verified} onChange={(e) => set({ verified: e.target.value })}>
              <option value="">All suppliers</option>
              <option value="true">Verified only</option>
            </Select>
          )}
        </Field>
        <Field label="Sort by">
          {(id) => (
            <Select id={id} value={filter.sort} onChange={(e) => set({ sort: e.target.value })}>
              <option value="newest">Newest</option>
              <option value="price_asc">Lowest price</option>
              <option value="price_desc">Highest price</option>
            </Select>
          )}
        </Field>
      </div>
      <QueryState query={products}>
        {(data) =>
          data.total === 0 ? (
            <EmptyState title="No products match">Try a different search or category.</EmptyState>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {config.data && data.items.map((p) => <ProductCard key={p.id} product={p} token={config.data.token} />)}
              </div>
              <Pagination {...data} onChange={(page) => set({ page })} />
            </>
          )
        }
      </QueryState>
    </>
  );
}

export default function DiscoverPage() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Discover />
    </main>
  );
}
