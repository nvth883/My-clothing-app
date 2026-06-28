import React, { useEffect, useMemo, useState, useRef } from 'react';
import axios from 'axios';
import { Spin, Empty, Row, Col, Button } from 'antd';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import ProductCard from './ProductCard';

const currencyFormatter = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  maximumFractionDigits: 0,
});

const categoryLabels = {
  dam_vay: 'Đầm/Váy',
  quan_jean: 'Quần Jean',
  quan_au: 'Quần Âu',
  ao_so_mi: 'Áo Sơ Mi',
  ao_khoac: 'Áo Khoác',
  ao_len: 'Áo Len',
  chan_vay: 'Chân Váy',
  quan_short: 'Quần Short',
  ao_phong: 'Áo Phông',
};

const getCurrentMonth = () => new Date().toISOString().slice(0, 7);

const formatMonthLabel = (month) => {
  if (!month) {
    return 'Tháng hiện tại';
  }

  const [year, monthNumber] = month.split('-');
  const date = new Date(Number(year), Number(monthNumber) - 1, 1);
  return date.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' });
};

function BestSellers({
  title = 'Top 5 Sản Phẩm Bán Chạy',
  subtitle = 'Xếp hạng theo doanh thu trong tháng',
  showMonthPicker = false,
  compact = false,
  isAdmin = false,
  className = '',
}) {
  const [month, setMonth] = useState(getCurrentMonth());
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({ revenue: 0, quantity: 0, orders: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sourceType, setSourceType] = useState('best-seller');
  const scrollRef = useRef(null);

  const scroll = (direction) => {
    if (scrollRef.current) {
      const scrollAmount = direction === 'left' ? -300 : 300;
      scrollRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  const fetchNewestProducts = async () => {
    const response = await axios.get('http://localhost:8080/products', {
      params: {
        page: 1,
        pageSize: 5,
        sort: 'newest',
      },
    });

    const payload = response.data || {};
    const products = payload.data || payload.items || payload || [];

    return products.map((product, index) => ({
      rank: index + 1,
      product_id: product.product_id,
      name: product.name,
      description: product.description,
      price: Number(product.price) || 0,
      url: product.url,
      category: product.category,
      totalQuantity: 0,
      totalRevenue: 0,
      totalOrders: 0,
      isNewestFallback: true,
    }));
  };

  useEffect(() => {
    const fetchBestSellers = async () => {
      try {
        setLoading(true);
        setError(null);
        setSourceType('best-seller');

        const response = await axios.get('http://localhost:8080/best-sellers', {
          params: { month },
        });

        const payload = response.data || {};
        const bestSellerItems = payload.items || [];

        if (bestSellerItems.length === 0) {
          const newestProducts = await fetchNewestProducts();
          setItems(newestProducts);
          setSourceType('newest-products');
        } else {
          setItems(bestSellerItems);
        }
        setSummary(payload.summary || { revenue: 0, quantity: 0, orders: 0 });
      } catch (fetchError) {
        try {
          const newestProducts = await fetchNewestProducts();
          setItems(newestProducts);
          setSummary({ revenue: 0, quantity: 0, orders: 0 });
          setSourceType('newest-products');
          setError(null);
        } catch (fallbackError) {
          console.error('Error fetching best seller data:', fetchError);
          console.error('Error fetching newest products fallback:', fallbackError);
          setError('Không thể tải dữ liệu sản phẩm.');
        }
      } finally {
        setLoading(false);
      }
    };

    fetchBestSellers();
  }, [month]);

  const monthLabel = useMemo(() => formatMonthLabel(month), [month]);

  return (
    <section className={`rounded-2xl bg-white shadow-sm border border-gray-100 p-4 md:p-6 ${className}`}>
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between mb-6">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-pink-500 font-semibold">Best seller</p>
          <h2 className="text-2xl font-bold text-gray-900 mt-1">{title}</h2>
          <p className="text-sm text-gray-500 mt-1">
            {sourceType === 'newest-products'
              ? 'Không có dữ liệu bán chạy trong tháng này, đang đề xuất 5 sản phẩm mới nhất.'
              : subtitle}
          </p>
        </div>

        <div className="flex flex-col gap-2 md:items-end">
          {showMonthPicker && (
            <label className="flex flex-col gap-1 text-sm font-medium text-gray-600">
              Chọn tháng
              <input
                type="month"
                value={month}
                onChange={(event) => setMonth(event.target.value)}
                className="h-10 rounded-lg border border-gray-300 bg-white px-3 text-gray-800 shadow-sm outline-none transition focus:border-pink-400 focus:ring-2 focus:ring-pink-100"
              />
            </label>
          )}
          <div className="text-sm text-gray-500 md:text-right">
            Đang xem: <span className="font-semibold text-gray-800">{monthLabel}</span>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex min-h-[220px] items-center justify-center">
          <Spin size="large" />
        </div>
      ) : error ? (
        <div className="py-10 text-center text-red-500">{error}</div>
      ) : items.length === 0 ? (
        <Empty description="Chưa có dữ liệu trong tháng này" className="py-10" />
      ) : (
        <>
          {isAdmin && sourceType === 'best-seller' && (
            <div className={`grid gap-3 mb-6 ${compact ? 'grid-cols-1 md:grid-cols-3' : 'grid-cols-1 md:grid-cols-3'}`}>
              <div className="rounded-xl bg-pink-50 p-4">
                <div className="text-xs uppercase tracking-wide text-pink-500 font-semibold">Doanh thu tháng</div>
                <div className="mt-2 text-xl font-bold text-gray-900">{currencyFormatter.format(summary.revenue || 0)}</div>
              </div>
              <div className="rounded-xl bg-blue-50 p-4">
                <div className="text-xs uppercase tracking-wide text-blue-500 font-semibold">Số sản phẩm bán</div>
                <div className="mt-2 text-xl font-bold text-gray-900">{summary.quantity || 0}</div>
              </div>
              <div className="rounded-xl bg-emerald-50 p-4">
                <div className="text-xs uppercase tracking-wide text-emerald-600 font-semibold">Số đơn hàng</div>
                <div className="mt-2 text-xl font-bold text-gray-900">{summary.orders || 0}</div>
              </div>
            </div>
          )}

          {isAdmin ? (
            <div className={`grid gap-4 ${compact ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-5'}`}>
              {items.map((item) => (
                <article
                  key={item.product_id}
                  className={`overflow-hidden rounded-2xl border border-gray-100 bg-gray-50 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${compact ? 'flex gap-4 p-4' : 'flex flex-col'}`}
                >
                  <div className={`${compact ? 'h-24 w-24 flex-shrink-0' : 'aspect-square w-full'} bg-white`}>
                    <img
                      src={item.url || '/images/placeholder-product.jpg'}
                      alt={item.name}
                      className="h-full w-full object-cover"
                      onError={(event) => {
                        event.currentTarget.onerror = null;
                        event.currentTarget.src = '/images/placeholder-product.jpg';
                      }}
                    />
                  </div>

                  <div className={`${compact ? 'flex-1' : 'p-4'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold uppercase tracking-wide text-pink-500">
                          #{item.rank}
                        </div>
                        <h3 className="mt-1 text-base font-semibold text-gray-900 line-clamp-2">{item.name}</h3>
                      </div>
                      <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-gray-600 shadow-sm">
                        {item.isNewestFallback ? 'Mới nhất' : (categoryLabels[item.category] || item.category)}
                      </span>
                    </div>

                    <div className="mt-3 space-y-2 text-sm text-gray-600">
                      {item.isNewestFallback ? (
                        <div className="flex items-center justify-between gap-2">
                          <span>Gợi ý</span>
                          <strong className="text-gray-900">Sản phẩm mới nhất</strong>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span>Doanh thu</span>
                            <strong className="text-gray-900">{currencyFormatter.format(item.totalRevenue || 0)}</strong>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span>Số lượng</span>
                            <strong className="text-gray-900">{item.totalQuantity || 0}</strong>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span>Số đơn</span>
                            <strong className="text-gray-900">{item.totalOrders || 0}</strong>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="relative group">
              <div className="absolute left-2 top-[100px] -translate-y-1/2 z-10 hidden md:flex opacity-0 group-hover:opacity-100 transition-opacity">
                <Button 
                  shape="circle" 
                  icon={<LeftOutlined />} 
                  className="shadow-md"
                  onClick={() => scroll('left')}
                />
              </div>
              <div className="absolute right-2 top-[100px] -translate-y-1/2 z-10 hidden md:flex opacity-0 group-hover:opacity-100 transition-opacity">
                <Button 
                  shape="circle" 
                  icon={<RightOutlined />} 
                  className="shadow-md"
                  onClick={() => scroll('right')}
                />
              </div>
              <div 
                ref={scrollRef}
                className="flex overflow-x-auto gap-4 pb-4 snap-x"
                style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
              >
                <style>
                  {`
                    .flex.overflow-x-auto::-webkit-scrollbar {
                      display: none;
                    }
                  `}
                </style>
                {items.map(product => (
                    <div 
                        key={product.product_id} 
                        className="flex-none w-[80vw] sm:w-[280px] snap-center"
                    >
                        <ProductCard 
                            product={product}
                        />
                    </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default BestSellers;