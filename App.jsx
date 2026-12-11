import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { INITIAL_ORDERS, LOCALITIES, VENDORS } from './data/catalog';
import {
  readLocal,
  saveOrderCloud,
  saveVendorPhotoCloud,
  subscribeOrders,
  subscribeVendorPhotos,
  updateOrderCloud,
  writeLocal,
} from './lib/cloudStore';
import { computeOrderTotals, formatINR } from './lib/payments';
import TopBar from './components/TopBar';
import HomeView from './components/HomeView';
import CategoryView from './components/CategoryView';
import BookingModal from './components/BookingModal';
import CheckoutDrawer from './components/CheckoutDrawer';
import MyBookingsView from './components/MyBookingsView';
import PartnerDashboard from './components/PartnerDashboard';
import AdminDashboard from './components/AdminDashboard';
import LegalModal from './components/LegalModal';

export default function App() {
  const [locality, setLocality] = useState(() =>
    readLocal('locality', LOCALITIES[0])
  );
  const [lang, setLang] = useState(() => readLocal('lang', 'en'));
  const [role, setRole] = useState('customer'); // 'customer' | 'partner' | 'admin'
  const [activeView, setActiveView] = useState('browse'); // 'browse' | 'bookings'
  const [activeCat, setActiveCat] = useState(null); // null = Home split hero | 'all' | category id

  const [search, setSearch] = useState('');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [selectedArea, setSelectedArea] = useState('all');
  const [highlightedVendorId, setHighlightedVendorId] = useState(null);

  const [cart, setCart] = useState(() => readLocal('cart', []));
  const [promoInput, setPromoInput] = useState('');
  const [cartOpen, setCartOpen] = useState(false);
  const [bookingVendor, setBookingVendor] = useState(null);
  const [legalPolicy, setLegalPolicy] = useState(null);

  const [orders, setOrders] = useState(INITIAL_ORDERS);
  const [vendorPhotos, setVendorPhotos] = useState({});
  const [copiedPhoneId, setCopiedPhoneId] = useState(null);
  const [toast, setToast] = useState('');

  useEffect(() => {
    writeLocal('locality', locality);
  }, [locality]);

  useEffect(() => {
    writeLocal('lang', lang);
  }, [lang]);

  useEffect(() => {
    writeLocal('cart', cart);
  }, [cart]);

  useEffect(() => {
    const unsubOrders = subscribeOrders(INITIAL_ORDERS, setOrders);
    const unsubPhotos = subscribeVendorPhotos(setVendorPhotos);
    return () => {
      unsubOrders();
      unsubPhotos();
    };
  }, []);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? '' : curr));
    }, 2600);
  };

  const totals = useMemo(
    () => computeOrderTotals(cart, promoInput),
    [cart, promoInput]
  );

  const handleSearchChange = (val) => {
    setSearch(val);
    if (val.trim()) {
      setActiveView('browse');
      if (activeCat === null) setActiveCat('all');
    }
  };

  const handleCopyPhone = (vendor) => {
    if (!vendor.phone) return;
    navigator.clipboard?.writeText(vendor.phone);
    setCopiedPhoneId(vendor.id);
    showToast(`Copied ${vendor.phone}`);
    setTimeout(() => setCopiedPhoneId(null), 1800);
  };

  const handleAddToCart = (cartItem) => {
    setCart((prev) => [...prev, cartItem]);
    setBookingVendor(null);
    showToast(`Added ${cartItem.vendorName} to cart`);
  };

  const handlePlaceOrder = ({
    customerName,
    customerPhone,
    locality: orderLocality,
    address,
    paymentMethod,
    utr,
    razorpayPaymentId,
  }) => {
    const newOrder = {
      id: `S1-${String(Math.floor(100000 + Math.random() * 899999))}`,
      createdAt: new Date().toISOString(),
      customerName,
      customerPhone,
      locality: orderLocality,
      address,
      items: cart,
      subtotal: totals.subtotal,
      discount: totals.discount,
      deliveryFee: 0, // Launch Free ₹0
      payableNow: totals.payableNow,
      balanceAtVenue: totals.balanceAtVenue,
      promoCode: totals.promoCode,
      paymentMethod,
      utr: utr || '',
      utrStatus:
        paymentMethod === 'upi'
          ? 'pending'
          : paymentMethod === 'razorpay'
          ? 'verified'
          : 'cash',
      razorpayPaymentId: razorpayPaymentId || '',
      status: 'Pending',
      dispatchStatus: cart.some((it) => ['more', 'milk', 'laundry'].includes(it.cat))
        ? 'Queued'
        : 'Not Required',
      riderName: '',
    };

    const nextOrders = [newOrder, ...orders];
    setOrders(nextOrders);
    writeLocal('orders', nextOrders);
    saveOrderCloud(newOrder);

    setCart([]);
    setPromoInput('');
    showToast(`Order ${newOrder.id} placed!`);
    return newOrder;
  };

  const handleUpdateOrderStatus = (orderId, status) => {
    const nextOrders = orders.map((o) =>
      o.id === orderId ? { ...o, status } : o
    );
    setOrders(nextOrders);
    writeLocal('orders', nextOrders);
    updateOrderCloud(orderId, { status });
    showToast(`Order ${orderId} marked ${status}`);
  };

  const handleVerifyUtr = (orderId, utrStatus) => {
    const patch = {
      utrStatus,
      status: utrStatus === 'verified' ? 'Accepted' : 'Rejected',
    };
    const nextOrders = orders.map((o) =>
      o.id === orderId ? { ...o, ...patch } : o
    );
    setOrders(nextOrders);
    writeLocal('orders', nextOrders);
    updateOrderCloud(orderId, patch);
    showToast(`Order ${orderId} UTR ${utrStatus}`);
  };

  const handleUpdateDispatch = (orderId, dispatchStatus, riderName) => {
    const patch = {
      dispatchStatus,
      riderName,
      status: dispatchStatus === 'Delivered' ? 'Completed' : 'Out for Service',
    };
    const nextOrders = orders.map((o) =>
      o.id === orderId ? { ...o, ...patch } : o
    );
    setOrders(nextOrders);
    writeLocal('orders', nextOrders);
    updateOrderCloud(orderId, patch);
    showToast(`Dispatch updated: ${dispatchStatus}`);
  };

  const handleToggleSubscription = (orderId, itemKey) => {
    let toggledState = false;
    const nextOrders = orders.map((o) => {
      if (o.id !== orderId) return o;
      const items = o.items.map((it) => {
        if (it.key !== itemKey || !it.subscription) return it;
        toggledState = !it.subscription.paused;
        return {
          ...it,
          subscription: { ...it.subscription, paused: toggledState },
        };
      });
      updateOrderCloud(orderId, { items });
      return { ...o, items };
    });
    setOrders(nextOrders);
    writeLocal('orders', nextOrders);
    showToast(
      toggledState
        ? '6 AM milk delivery paused'
        : '6 AM milk delivery resumed'
    );
  };

  const handleSaveVendorPhoto = async (vendorId, url) => {
    setVendorPhotos((prev) => ({ ...prev, [vendorId]: url }));
    await saveVendorPhotoCloud(vendorId, url);
    showToast('Partner storefront photo updated');
  };

  const handleResetDemo = () => {
    setCart([]);
    setPromoInput('');
    setOrders(INITIAL_ORDERS);
    writeLocal('orders', INITIAL_ORDERS);
    setRole('customer');
    setActiveView('browse');
    setActiveCat(null);
    setSearch('');
    setVerifiedOnly(false);
    setSelectedArea('all');
    showToast('Demo data reset');
  };

  const showHomeSplitHero =
    role === 'customer' &&
    activeView === 'browse' &&
    activeCat === null &&
    !search.trim();

  return (
    <div className="flex min-h-screen flex-col bg-slate-50/40 text-slate-900">
      <TopBar
        locality={locality}
        setLocality={setLocality}
        search={search}
        setSearch={handleSearchChange}
        lang={lang}
        setLang={setLang}
        role={role}
        setRole={(nextRole) => {
          setRole(nextRole);
          if (nextRole === 'customer') setActiveView('browse');
        }}
        cartCount={cart.length}
        cartTotal={totals.payableNow}
        onOpenCart={() => setCartOpen(true)}
        activeView={activeView}
        setActiveView={setActiveView}
        onResetHome={() => {
          setRole('customer');
          setActiveView('browse');
          setActiveCat(null);
          setSearch('');
          setHighlightedVendorId(null);
        }}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-5 sm:px-5 sm:py-6">
        {role === 'partner' ? (
          <PartnerDashboard
            vendors={VENDORS}
            vendorPhotos={vendorPhotos}
            onSaveVendorPhoto={handleSaveVendorPhoto}
            orders={orders}
            onUpdateOrderStatus={handleUpdateOrderStatus}
          />
        ) : role === 'admin' ? (
          <AdminDashboard
            orders={orders}
            onVerifyUtr={handleVerifyUtr}
            onUpdateDispatch={handleUpdateDispatch}
            onUpdateOrderStatus={handleUpdateOrderStatus}
          />
        ) : activeView === 'bookings' ? (
          <MyBookingsView
            lang={lang}
            orders={orders}
            onToggleSubscription={handleToggleSubscription}
            onBackBrowse={() => setActiveView('browse')}
          />
        ) : showHomeSplitHero ? (
          <HomeView
            lang={lang}
            locality={locality}
            vendors={VENDORS}
            vendorPhotos={vendorPhotos}
            onSelectCategory={(catId) => {
              setActiveCat(catId);
              setSelectedArea('all');
              setHighlightedVendorId(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSelectVendor={(v) => {
              setActiveCat(v.cat);
              setHighlightedVendorId(v.id);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenBooking={(v) => setBookingVendor(v)}
            copiedPhoneId={copiedPhoneId}
            onCopyPhone={handleCopyPhone}
          />
        ) : (
          <CategoryView
            lang={lang}
            activeCat={activeCat || 'all'}
            setActiveCat={setActiveCat}
            vendors={VENDORS}
            vendorPhotos={vendorPhotos}
            verifiedOnly={verifiedOnly}
            setVerifiedOnly={setVerifiedOnly}
            selectedArea={selectedArea}
            setSelectedArea={setSelectedArea}
            searchQuery={search}
            highlightedVendorId={highlightedVendorId}
            onBackHome={() => {
              setActiveCat(null);
              setSearch('');
              setHighlightedVendorId(null);
            }}
            onOpenBooking={(v) => setBookingVendor(v)}
            copiedPhoneId={copiedPhoneId}
            onCopyPhone={handleCopyPhone}
            cart={cart}
            totals={totals}
            onOpenCart={() => setCartOpen(true)}
            onApplyPromoQuick={() => {
              setPromoInput('SIDDIPET100');
              showToast('Promo SIDDIPET100 applied (₹100 off)');
            }}
          />
        )}
      </main>

      {/* Gateway-Compliant Legal Footer */}
      <footer className="mt-10 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-4 py-6 text-center text-xs text-slate-500 sm:flex-row sm:text-left">
          <div>
            <span className="font-extrabold text-slate-800">Siddipet One</span> ·
            siddipetone.com · Hyperlocal Marketplace for Siddipet, Telangana (502103)
          </div>

          <div className="flex flex-wrap items-center justify-center gap-4 font-semibold text-slate-600">
            <button
              type="button"
              onClick={() => setLegalPolicy('privacy')}
              className="hover:text-violet-700 hover:underline"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setLegalPolicy('terms')}
              className="hover:text-violet-700 hover:underline"
            >
              Terms of Service
            </button>
            <button
              type="button"
              onClick={() => setLegalPolicy('refund')}
              className="hover:text-violet-700 hover:underline"
            >
              Refund Policy
            </button>
            <button
              type="button"
              onClick={() => setLegalPolicy('contact')}
              className="hover:text-violet-700 hover:underline"
            >
              Contact & KYC Desk
            </button>
            <button
              type="button"
              onClick={handleResetDemo}
              className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-700"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset Demo</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Floating Cart Bar */}
      {role === 'customer' && cart.length > 0 && !cartOpen && (
        <div className="fixed inset-x-0 bottom-3 z-30 px-3 lg:hidden">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="mx-auto flex w-full max-w-md items-center justify-between rounded-2xl bg-slate-900 px-5 py-3 text-xs font-extrabold text-white shadow-xl"
          >
            <span>
              {cart.length} item{cart.length > 1 ? 's' : ''} · {formatINR(totals.payableNow)}{' '}
              <span className="text-emerald-400">(₹0 Del)</span>
            </span>
            <span className="inline-flex items-center gap-1 text-violet-300">
              View Cart <ArrowRight className="h-3.5 w-3.5" />
            </span>
          </button>
        </div>
      )}

      {/* Focused Booking Modal */}
      {bookingVendor && (
        <BookingModal
          vendor={bookingVendor}
          vendorPhoto={vendorPhotos[bookingVendor.id]}
          locality={locality}
          onClose={() => setBookingVendor(null)}
          onAddToCart={handleAddToCart}
        />
      )}

      {/* Checkout Drawer */}
      <CheckoutDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        cart={cart}
        setCart={setCart}
        promoInput={promoInput}
        setPromoInput={setPromoInput}
        totals={totals}
        locality={locality}
        onPlaceOrder={handlePlaceOrder}
        onGoBookings={() => {
          setCartOpen(false);
          setActiveView('bookings');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />

      {/* Legal Policy Modals */}
      <LegalModal policyKey={legalPolicy} onClose={() => setLegalPolicy(null)} />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-16 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-lg lg:bottom-6"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
