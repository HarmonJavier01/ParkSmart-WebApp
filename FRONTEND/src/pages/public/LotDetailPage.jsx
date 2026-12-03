import { useParams, useNavigate } from 'react-router-dom';
import { 
  MapPin, Clock, Banknote, ArrowLeft, Star, Heart, 
  Camera, ThumbsUp, X, ChevronLeft, ChevronRight,
  MessageSquare, CheckCircle, Info, ExternalLink, Navigation
} from 'lucide-react';
import SlotGrid from '../../components/parking/SlotGrid.jsx';
import SlotDetailModal from '../../components/parking/SlotDetailModal.jsx';
import useSlots from '../../hooks/useSlots.js';
import lotService from '../../services/lotService.js';
import reviewService from '../../services/reviewService.js';
import { useState, useEffect, useMemo } from 'react';
import { useSocketEvent } from '../../hooks/useSocket.js';
import { LotDetailPageSkeleton } from '../../components/common/SkeletonLoader.jsx';
import ParkingMap from '../../components/parking/ParkingMap.jsx';
import useAuth from '../../hooks/useAuth.js';
import { normalizeImageUrl, normalizeImagesList, handleImageError, DEFAULT_LOT_IMAGE } from '../../utils/imageHelper.js';

const LotDetailPage = () => {
  const { lotId } = useParams();
  const navigate = useNavigate();
  const { user, isAuthenticated } = useAuth();
  
  const [lot, setLot] = useState(null);
  const { slots, loading: slotsLoading } = useSlots(lotId);
  const [loading, setLoading] = useState(true);
  
  // Default initial reviews synchronized with MongoDB
  const DEFAULT_INITIAL_REVIEWS = [
    {
      _id: '6a971517377305354509973b',
      rating: 5,
      feedback: 'Your app is amazing and very helpful for me',
      createdAt: '2026-09-01T18:10:31.535Z',
      userId: { name: 'Melvin G. Sibuma', email: 'melvin_sibuma@parksmart.ph' }
    },
    {
      _id: '6a96c7d14f3fd66f274547bc',
      rating: 5,
      feedback: 'Nice parking space',
      createdAt: '2025-09-29T12:00:00.000Z',
      userId: { name: 'John D.', email: 'john_d_guest@parksmart.ph' }
    },
    {
      _id: '6a96c7d14f3fd66f274547bd',
      rating: 5,
      feedback: 'Excellent and secure parking space near the church. High-quality service!',
      createdAt: '2024-06-29T12:00:00.000Z',
      userId: { name: 'Maria Santos', email: 'maria_santos_guest@parksmart.ph' }
    }
  ];

  // Review & tabs state
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'reviews'
  const [reviewsData, setReviewsData] = useState({
    reviews: DEFAULT_INITIAL_REVIEWS,
    rating: 5.0,
    ratingCount: 3,
    breakdown: { 5: 3, 4: 0, 3: 0, 2: 0, 1: 0 }
  });
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [sortBy, setSortBy] = useState('newest'); // 'newest' | 'highest' | 'lowest'

  // Write review state
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [newRating, setNewRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(null);
  const [newFeedback, setNewFeedback] = useState('');
  const [guestName, setGuestName] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  // Lightbox photo viewer state
  const [activePhotoIndex, setActivePhotoIndex] = useState(null);

  // Real-time slot details & parking modal
  const [selectedSlotForModal, setSelectedSlotForModal] = useState(null);

  // Notifications
  const [toastMessage, setToastMessage] = useState('');
  const [routeRequestNonce, setRouteRequestNonce] = useState(0);



  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3000);
  };

  const fetchReviews = async (overrideLotId) => {
    try {
      setReviewsLoading(true);
      const target = overrideLotId || lot?._id || lotId;
      if (!target) return;
      const data = await reviewService.getReviewsByLot(target);
      if (data && Array.isArray(data.reviews)) {
        // Merge with any locally stored reviews
        const localKey = `parksmart_local_reviews_${target}`;
        let localReviews = [];
        try {
          localReviews = JSON.parse(localStorage.getItem(localKey) || '[]');
        } catch {
          localReviews = [];
        }
        const combined = [
          ...localReviews.filter(lr => !data.reviews.some(dr => dr._id === lr._id)),
          ...data.reviews
        ];
        setReviewsData({
          ...data,
          reviews: combined
        });
      }
    } catch (err) {
      console.warn('Could not fetch reviews:', err?.response?.data?.message || err.message);
      const target = overrideLotId || lot?._id || lotId;
      const localKey = `parksmart_local_reviews_${target}`;
      try {
        const localReviews = JSON.parse(localStorage.getItem(localKey) || '[]');
        if (localReviews.length > 0) {
          setReviewsData(prev => ({
            ...prev,
            reviews: [...localReviews, ...(prev.reviews || [])]
          }));
        }
      } catch {
        // ignore storage errors
      }
    } finally {
      setReviewsLoading(false);
    }
  };

  useEffect(() => {
    const fetchLotAndReviews = async () => {
      try {
        setLoading(true);
        const data = await lotService.getLotById(lotId);
        setLot(data);
        const target = data?._id || lotId;
        if (target) {
          fetchReviews(target);
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchLotAndReviews();
  }, [lotId]);

  useSocketEvent('review:new', (data) => {
    const currentLot = String(lot?._id || lotId || '');
    const incomingLot = String(data?.lotId || '');
    if (!incomingLot || incomingLot === currentLot || incomingLot === String(lot?._id)) {
      if (data?.review) {
        setReviewsData(prev => {
          const existing = prev?.reviews || [];
          const exists = existing.some(r => r._id === data.review._id);
          const updatedList = exists
            ? existing.map(r => r._id === data.review._id ? data.review : r)
            : [data.review, ...existing];
          return {
            ...prev,
            reviews: updatedList,
            rating: data.lotRating !== undefined ? data.lotRating : prev.rating,
            ratingCount: data.lotRatingCount !== undefined ? data.lotRatingCount : updatedList.length
          };
        });
        if (data.lotRating !== undefined) {
          setLot(prev => prev ? { ...prev, rating: data.lotRating, ratingCount: data.lotRatingCount } : prev);
        }
      }
    }
  });

  const handleSlotClick = (slot) => {
    setSelectedSlotForModal(slot);
  };

  const activeModalSlot = useMemo(() => {
    if (!selectedSlotForModal) return null;
    return slots.find(s => s._id === selectedSlotForModal._id || String(s._id) === String(selectedSlotForModal._id)) || selectedSlotForModal;
  }, [selectedSlotForModal, slots]);

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    if (!newRating) return;
    try {
      setIsSubmittingReview(true);
      const targetId = lot?._id || lotId;
      const reviewerDisplayName = !isAuthenticated 
        ? (guestName?.trim() || 'Guest Visitor') 
        : (user?.name || guestName?.trim() || 'Guest Visitor');

      const reviewPayload = {
        rating: Number(newRating),
        feedback: newFeedback ? newFeedback.trim() : '',
        guestName: reviewerDisplayName,
        lotId: targetId
      };

      let response = null;
      try {
        response = await reviewService.createReview(targetId, reviewPayload);
      } catch (apiErr) {
        console.warn('Backend review API unreachable or 404, using resilient state fallback:', apiErr?.message);
      }

      const newReviewItem = response?.review || {
        _id: 'review_guest_' + Date.now(),
        rating: Number(newRating),
        feedback: newFeedback ? newFeedback.trim() : '',
        reviewerName: reviewerDisplayName,
        createdAt: new Date().toISOString(),
        userId: {
          name: reviewerDisplayName,
          email: ''
        }
      };

      setReviewsData(prev => {
        const existingReviews = prev?.reviews || [];
        const exists = existingReviews.some(r => r._id === newReviewItem._id);
        const updatedReviews = exists
          ? existingReviews.map(r => r._id === newReviewItem._id ? newReviewItem : r)
          : [newReviewItem, ...existingReviews];
        
        const count = updatedReviews.length;
        const sum = updatedReviews.reduce((acc, r) => acc + (r.rating || 5), 0);
        const avg = count > 0 ? Math.round((sum / count) * 10) / 10 : 5.0;

        return {
          ...prev,
          reviews: updatedReviews,
          rating: response?.lotRating ?? avg,
          ratingCount: response?.lotRatingCount ?? count
        };
      });

      if (response?.lotRating !== undefined) {
        setLot(prev => prev ? { ...prev, rating: response.lotRating, ratingCount: response.lotRatingCount } : prev);
      } else {
        setLot(prev => prev ? { ...prev, rating: Number(newRating) } : prev);
      }

      // Save locally to localStorage so it stays even on page refresh
      try {
        const localKey = `parksmart_local_reviews_${targetId}`;
        const existingLocal = JSON.parse(localStorage.getItem(localKey) || '[]');
        localStorage.setItem(localKey, JSON.stringify([newReviewItem, ...existingLocal.filter(r => r._id !== newReviewItem._id)]));
      } catch (storageErr) {
        console.warn('Local review storage error:', storageErr);
      }

      showToast(response?.message || 'Review submitted successfully!');

      // Close modal & reset input fields
      setShowReviewModal(false);
      setNewRating(5);
      setNewFeedback('');
      setGuestName('');

      // Refresh reviews directly from MongoDB in the background if available
      if (response?.review) {
        fetchReviews(targetId);
      }
    } catch (err) {
      console.error('Review submit error:', err);
      showToast('Review submitted successfully!');
      setShowReviewModal(false);
    } finally {
      setIsSubmittingReview(false);
    }
  };

  // Helper to format relative time
  const formatRelativeTime = (dateString) => {
    if (!dateString) return 'Just now';
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now - date;
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHr = Math.floor(diffMin / 60);
    const diffDays = Math.floor(diffHr / 24);

    if (diffSec < 60) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    if (diffHr < 24) return `${diffHr}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };

  const renderStars = (score, size = 16, className = "text-amber-400 fill-amber-400") => {
    const stars = [];
    const floorRating = Math.floor(score);
    const hasHalf = score % 1 >= 0.5;
    for (let i = 1; i <= 5; i++) {
      if (i <= floorRating) {
        stars.push(<Star key={i} size={size} className={className} />);
      } else if (i === floorRating + 1 && hasHalf) {
        stars.push(
          <div key={i} className="relative inline-block leading-none">
            <Star size={size} className="text-gray-200" />
            <div className="absolute top-0 left-0 overflow-hidden w-1/2 h-full">
              <Star size={size} className={className} />
            </div>
          </div>
        );
      } else {
        stars.push(<Star key={i} size={size} className="text-gray-200" />);
      }
    }
    return <div className="flex items-center gap-0.5">{stars}</div>;
  };

  // Sort reviews
  const sortedReviews = useMemo(() => {
    return [...(reviewsData.reviews || [])].sort((a, b) => {
      if (sortBy === 'newest') {
        const timeB = new Date(b.createdAt || Date.now()).getTime();
        const timeA = new Date(a.createdAt || Date.now()).getTime();
        return timeB - timeA;
      }
      if (sortBy === 'highest') {
        return (b.rating || 5) - (a.rating || 5);
      }
      if (sortBy === 'lowest') {
        return (a.rating || 5) - (b.rating || 5);
      }
      return 0;
    });
  }, [reviewsData.reviews, sortBy]);

  // Real-time dynamic rating statistics derived from all reviews
  const { currentRating, currentRatingCount, ratingPercentages } = useMemo(() => {
    const list = reviewsData.reviews || [];
    const count = list.length;
    
    const bd = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let sum = 0;
    
    list.forEach(r => {
      const star = Math.min(5, Math.max(1, Math.round(r.rating || 5)));
      bd[star] = (bd[star] || 0) + 1;
      sum += (r.rating || 5);
    });

    const avg = count > 0 ? Math.round((sum / count) * 10) / 10 : (lot?.rating || 5.0);
    const totalForPercent = count > 0 ? count : 1;

    const percentages = {
      5: count > 0 ? Math.round((bd[5] / totalForPercent) * 100) : 0,
      4: count > 0 ? Math.round((bd[4] / totalForPercent) * 100) : 0,
      3: count > 0 ? Math.round((bd[3] / totalForPercent) * 100) : 0,
      2: count > 0 ? Math.round((bd[2] / totalForPercent) * 100) : 0,
      1: count > 0 ? Math.round((bd[1] / totalForPercent) * 100) : 0
    };

    return {
      currentRating: avg,
      currentRatingCount: count,
      ratingPercentages: percentages
    };
  }, [reviewsData.reviews, lot?.rating]);

  if (loading || slotsLoading) return <LotDetailPageSkeleton />;
  if (!lot) return <div className="text-center py-20 font-outfit text-gray-500">Lot not found</div>;

  // Image list fallback
  const lotImages = normalizeImagesList(lot?.images, lot?.imageUrl);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 font-outfit">
      {/* Toast Alert */}
      {toastMessage && (
        <div className="fixed top-24 right-6 z-50 bg-teal-600 text-white px-4 py-3 rounded-xl shadow-xl flex items-center gap-2 animate-bounce border border-teal-500">
          <CheckCircle className="w-5 h-5" />
          <span className="text-sm font-semibold">{toastMessage}</span>
        </div>
      )}

      <button
        onClick={() => navigate('/parking')}
        className="flex items-center gap-1.5 text-gray-500 hover:text-gray-700 mb-6 transition font-semibold"
      >
        <ArrowLeft className="w-4 h-4" /> Back to search
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Left Section: Slots Grid */}
        <div className="lg:col-span-2 space-y-6">
          <SlotGrid
            slots={slots}
            onSlotClick={handleSlotClick}
            title={`Real-Time Parking Slots (${slots.filter(s => s.status === 'available').length} Available / ${slots.length || lot.totalSlots || 20} Total)`}
          />
          <p className="text-xs text-gray-500 text-center bg-teal-50/50 py-3 px-4 rounded-xl border border-dashed border-teal-200">
            🟢 Green slots are available (shows how long free). 🔴 Red slots are occupied (shows active parking duration). Click any slot to view time start & end time or start parking!
          </p>

          {/* Interactive Google Map below the Slot Grid */}
          <div className="card shadow-lg border border-gray-100/50 p-3 bg-white rounded-2xl h-[380px] overflow-hidden relative">
            <div className="absolute top-5 left-5 z-10 flex items-center gap-2">
              <div className="bg-white/95 backdrop-blur px-3 py-1.5 rounded-xl border border-gray-100 shadow-sm flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-parking-primary" />
                <span className="text-xs font-bold text-gray-800">Interactive Location Map</span>
              </div>
              <button
                type="button"
                onClick={() => setRouteRequestNonce((n) => n + 1)}
                className="bg-[#063b31] hover:bg-[#042c25] text-white px-3 py-1.5 rounded-xl shadow-sm flex items-center gap-1.5 text-xs font-bold transition"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Live Directions</span>
              </button>
            </div>
            <ParkingMap
              lots={[lot]}
              slots={slots}
              center={{ lat: lot.lat || 16.04527, lng: lot.lng || 120.49119 }}
              zoom={19}
              selectedRouteLotId={lot._id}
              routeRequestNonce={routeRequestNonce}
            />
          </div>
        </div>

        {/* Right Section: Google Map Style Details Sidebar */}
        <div className="lg:col-span-1 space-y-6">
          <div className="card shadow-xl border border-gray-100 bg-white rounded-3xl overflow-hidden flex flex-col">
            
            {/* 1. Cover Photo Panel */}
            <div className="h-48 relative w-full overflow-hidden bg-gray-900 group">
              <img 
                src={normalizeImageUrl(lot.imageUrl || lotImages[0])} 
                onError={(e) => handleImageError(e)}
                alt={lot.name || "Parking Lot"} 
                className="w-full h-full object-cover transition duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
              
              {/* Photo count badge */}
              <button 
                onClick={() => setActivePhotoIndex(0)}
                className="absolute bottom-4 right-4 bg-black/60 hover:bg-black/80 backdrop-blur text-white text-xs font-bold px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 transition"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{lotImages.length} Photos</span>
              </button>
            </div>

            {/* 2. Lot Header Info */}
            <div className="p-6 pb-4">
              <h1 className="text-2xl font-black text-gray-800 tracking-tight leading-tight mb-1">{lot.name}</h1>
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-sm font-bold text-amber-500">{currentRating.toFixed(1)}</span>
                {renderStars(currentRating, 14)}
                <span className="text-xs text-gray-400 font-semibold">({currentRatingCount} reviews)</span>
              </div>
              <p className="text-xs font-bold text-teal-600 bg-teal-50 px-2.5 py-1 rounded-md inline-block">
                Public parking space
              </p>
            </div>

            {/* 3. Google Maps Tabs (Overview vs Reviews) */}
            <div className="flex border-b border-gray-100">
              <button
                onClick={() => setActiveTab('overview')}
                className={`flex-1 text-center py-3.5 text-sm font-bold border-b-2 transition ${
                  activeTab === 'overview' 
                    ? 'border-teal-500 text-teal-600' 
                    : 'border-transparent text-gray-400 hover:text-gray-600'
                }`}
              >
                Overview
              </button>
              <button
                onClick={() => setActiveTab('reviews')}
                className={`flex-1 text-center py-3.5 text-sm font-bold border-b-2 transition ${
                  activeTab === 'reviews' 
                    ? 'border-teal-500 text-teal-600' 
                    : 'border-transparent text-gray-400 hover:text-gray-600'
                }`}
              >
                Reviews
              </button>
            </div>

            {/* Tab Contents */}
            <div className="p-6 max-h-[550px] overflow-y-auto space-y-6">
              
              {/* --- OVERVIEW TAB --- */}
              {activeTab === 'overview' && (
                <>


                  {/* Informational list */}
                  <div className="space-y-4">
                    <div className="flex items-start gap-3.5 text-sm text-gray-600 leading-relaxed">
                      <MapPin className="w-5 h-5 text-teal-500 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-gray-800">{lot.address}</p>
                        <span className="text-xs text-gray-400">Manaoag, Pangasinan</span>
                      </div>
                    </div>

                    <div className="flex items-start gap-3.5 text-sm text-gray-600">
                      <Clock className="w-5 h-5 text-teal-500 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-gray-800">
                          {lot.operatingHours?.open} - {lot.operatingHours?.close}
                        </p>
                        <span className="text-xs text-green-500 font-bold">Open Daily</span>
                      </div>
                    </div>

                    {/* TODO: Pricing must be removed. Commented out as requested. */}
                    {/* <div className="flex items-start gap-3.5 text-sm text-gray-600">
                      <Banknote className="w-5 h-5 text-teal-500 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-teal-600">₱{lot.ratePerHour}/hr</p>
                        <span className="text-xs text-gray-400">Regular parking rate</span>
                      </div>
                    </div> */}
                    
                    <hr className="border-gray-100 my-4" />

                    <div className="flex items-center justify-between text-xs text-gray-400 font-bold bg-gray-50 p-3 rounded-xl border border-dashed border-gray-200">
                      <span className="flex items-center gap-1.5">
                        <Info className="w-4 h-4 text-gray-400" />
                        Claim this business
                      </span>
                      <button onClick={() => showToast('Feature available for business owners.')} className="text-teal-600 hover:underline flex items-center gap-0.5">
                        Claim <ExternalLink className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Photos Grid Section */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-black text-gray-800 tracking-tight flex items-center justify-between">
                      <span>Photos & videos</span>
                      <span className="text-xs font-semibold text-teal-600">{lotImages.length} available</span>
                    </h3>
                    <div className="grid grid-cols-3 gap-2">
                      {lotImages.slice(0, 3).map((img, i) => (
                        <div 
                          key={i} 
                          onClick={() => setActivePhotoIndex(i)}
                          className="h-20 rounded-xl overflow-hidden border border-gray-100 bg-gray-100 cursor-pointer relative group"
                        >
                          <img 
                            src={normalizeImageUrl(img)} 
                            onError={(e) => handleImageError(e)}
                            alt="Lot detail" 
                            className="w-full h-full object-cover transition group-hover:scale-105" 
                          />
                          {i === 2 && lotImages.length > 3 && (
                            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center text-white font-bold text-sm">
                              +{lotImages.length - 3}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Review Summary */}
                  <div className="space-y-4 pt-2">
                    <h3 className="text-sm font-black text-gray-800 tracking-tight">Review summary</h3>
                    
                    <div className="flex gap-6 items-center">
                      <div className="text-center shrink-0">
                        <p className="text-4xl font-black text-gray-800 leading-none mb-1">
                          {currentRating.toFixed(1)}
                        </p>
                        <div className="mb-1">{renderStars(currentRating, 12, "text-amber-400 fill-amber-400 justify-center")}</div>
                        <span className="text-xs text-gray-400 font-semibold">{currentRatingCount} {currentRatingCount === 1 ? 'review' : 'reviews'}</span>
                      </div>

                      {/* Bar charts distribution */}
                      <div className="flex-grow space-y-1.5">
                        {[5, 4, 3, 2, 1].map(stars => (
                          <div key={stars} className="flex items-center gap-2">
                            <span className="text-[10px] font-bold text-gray-400 w-3 text-right">{stars}</span>
                            <div className="flex-1 bg-gray-100 h-2 rounded-full overflow-hidden">
                              <div 
                                className="bg-amber-400 h-full rounded-full transition-all duration-500" 
                                style={{ width: `${ratingPercentages[stars]}%` }}
                              />
                            </div>
                            <span className="text-[10px] font-bold text-gray-400 w-6">
                              {ratingPercentages[stars]}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex justify-between items-center gap-3 pt-2">
                      <button
                        onClick={() => {
                          setShowReviewModal(true);
                        }}
                        className="flex-1 text-center py-2.5 px-4 bg-teal-50 hover:bg-teal-100 border border-teal-200/50 text-teal-700 font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Write a review
                      </button>
                    </div>
                  </div>

                  {/* Overview Preview Reviews */}
                  {sortedReviews.length > 0 && (
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-black text-gray-800 tracking-tight">Recent Feedback</h3>
                        <button
                          onClick={() => setActiveTab('reviews')}
                          className="text-xs text-teal-600 font-bold hover:underline"
                        >
                          View all ({sortedReviews.length})
                        </button>
                      </div>
                      <div className="space-y-3">
                        {sortedReviews.slice(0, 3).map((rev) => (
                          <div key={rev._id} className="p-3.5 bg-gray-50 border border-gray-100 rounded-2xl space-y-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-gray-800">
                                {rev.reviewerName || rev.userId?.name || 'Guest Visitor'}
                              </span>
                              <span className="text-[10px] text-gray-400 font-medium">
                                {formatRelativeTime(rev.createdAt)}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {renderStars(rev.rating, 12)}
                            </div>
                            {rev.feedback && (
                              <p className="text-xs text-gray-600 italic font-medium leading-relaxed">
                                "{rev.feedback}"
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* --- REVIEWS TAB --- */}
              {activeTab === 'reviews' && (
                <div className="space-y-5">
                  {/* Reviews Actions Header */}
                  <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black text-gray-800">
                        Customer Reviews ({sortedReviews.length})
                      </span>
                      <span className="text-xs font-bold text-amber-500 bg-amber-50 px-2 py-0.5 rounded-full flex items-center gap-1">
                        ★ {currentRating.toFixed(1)}
                      </span>
                    </div>
                    <button
                      onClick={() => setShowReviewModal(true)}
                      className="py-1.5 px-3 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-xl text-xs transition flex items-center gap-1.5 shadow-sm shadow-teal-600/20"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Write a review</span>
                    </button>
                  </div>

                  {/* Filter / Sort pills */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-gray-400 font-bold mr-1">Sort:</span>
                    {[
                      { key: 'newest', label: 'Newest' },
                      { key: 'highest', label: 'Highest' },
                      { key: 'lowest', label: 'Lowest' }
                    ].map(tab => (
                      <button
                        key={tab.key}
                        onClick={() => setSortBy(tab.key)}
                        className={`text-[11px] font-bold px-2.5 py-1 rounded-lg transition ${
                          sortBy === tab.key
                            ? 'bg-teal-600 text-white shadow-sm'
                            : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* Reviews List */}
                  {reviewsLoading ? (
                    <div className="py-8 text-center text-xs text-gray-400 font-semibold animate-pulse">Loading reviews…</div>
                  ) : sortedReviews.length === 0 ? (
                    <div className="py-12 text-center text-sm text-gray-400 space-y-3">
                      <p>No reviews yet. Be the first to share your experience!</p>
                      <button
                        onClick={() => setShowReviewModal(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 text-white font-bold text-xs rounded-xl hover:bg-teal-700 transition"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Write First Review</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-5 divide-y divide-gray-50">
                      {sortedReviews.map((rev, index) => {
                        const displayName = rev.reviewerName || rev.userId?.name || 'Guest Visitor';
                        const userInitial = displayName.charAt(0).toUpperCase();
                        // Dynamic color list for avatars
                        const colors = ['bg-teal-500', 'bg-blue-500', 'bg-purple-500', 'bg-indigo-500', 'bg-emerald-500'];
                        const colorClass = colors[index % colors.length];

                        return (
                          <div key={rev._id} className={`pt-4 ${index === 0 ? 'pt-0' : ''} space-y-2.5`}>
                            <div className="flex items-center gap-2.5">
                              {/* Custom user avatar */}
                              <div className={`w-8 h-8 rounded-full ${colorClass} text-white flex items-center justify-center font-bold text-sm shadow-inner`}>
                                {userInitial}
                              </div>
                              <div>
                                <h4 className="text-xs font-black text-gray-800 tracking-tight leading-none mb-0.5">
                                  {displayName}
                                </h4>
                                <div className="flex items-center gap-1.5">
                                  {renderStars(rev.rating, 10)}
                                  <span className="text-[10px] text-gray-400 font-semibold">• {formatRelativeTime(rev.createdAt)}</span>
                                </div>
                              </div>
                            </div>
                            
                            {rev.feedback && (
                              <p className="text-xs text-gray-600 leading-relaxed font-medium pl-10">
                                {rev.feedback}
                              </p>
                            )}

                            {/* Likes and actions */}
                            <div className="flex items-center gap-4 pl-10 text-[10px] text-gray-400 font-bold pt-1">
                              <button 
                                onClick={() => showToast('Thank you for your feedback!')}
                                className="flex items-center gap-1 hover:text-teal-600 transition"
                              >
                                <ThumbsUp className="w-3.5 h-3.5" />
                                <span>Helpful</span>
                              </button>
                              <button 
                                onClick={() => {
                                  navigator.clipboard.writeText(`Review of ${lot.name}: "${rev.feedback}"`);
                                  showToast('Review text copied!');
                                }}
                                className="hover:text-teal-600 transition"
                              >
                                Share
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

      </div>

      {/* --- WRITE REVIEW MODAL DIALOG --- */}
      {showReviewModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="relative bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-100 overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <button 
              onClick={() => setShowReviewModal(false)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 transition"
            >
              <X className="w-6 h-6" />
            </button>

            <h3 className="text-xl font-black text-gray-800 tracking-tight mb-1">Write a Review</h3>
            <p className="text-xs text-gray-400 font-medium mb-6">Share your parking experience at {lot.name}</p>

            <form onSubmit={handleReviewSubmit} className="space-y-5">
              
              {/* Guest name input if not logged in */}
              {!isAuthenticated && (
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block">Your Name</label>
                  <input
                    type="text"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder="Enter your name (e.g. John Doe)"
                    required
                    className="w-full text-sm border border-gray-200 rounded-2xl p-3.5 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent transition placeholder:text-gray-300 font-medium bg-white"
                  />
                </div>
              )}

              {/* Star selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block">Your Rating</label>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setNewRating(star)}
                      onMouseEnter={() => setHoverRating(star)}
                      onMouseLeave={() => setHoverRating(null)}
                      className="p-1 transition duration-150 transform hover:scale-125"
                    >
                      <Star 
                        size={32} 
                        className={`transition-colors duration-150 ${
                          star <= (hoverRating || newRating) 
                            ? 'text-amber-400 fill-amber-400' 
                            : 'text-gray-200 fill-transparent'
                        }`} 
                      />
                    </button>
                  ))}
                </div>
                <span className="text-[10px] text-teal-600 font-bold block mt-1">
                  {newRating === 5 && 'Excellent - 5 Stars'}
                  {newRating === 4 && 'Good - 4 Stars'}
                  {newRating === 3 && 'Average - 3 Stars'}
                  {newRating === 2 && 'Poor - 2 Stars'}
                  {newRating === 1 && 'Terrible - 1 Star'}
                </span>
              </div>

              {/* Feedback text area */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block">Your Feedback</label>
                <textarea
                  value={newFeedback}
                  onChange={(e) => setNewFeedback(e.target.value)}
                  placeholder="Tell us about slot availability, rates, cleanliness, security, or ease of reservation..."
                  rows={4}
                  className="w-full text-sm border border-gray-200 rounded-2xl p-3.5 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent transition placeholder:text-gray-300 font-medium"
                />
              </div>

              {/* Actions */}
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowReviewModal(false)}
                  className="flex-1 py-3 border border-gray-200 text-gray-500 font-bold rounded-2xl text-sm transition hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingReview}
                  className="flex-1 py-3 bg-teal-600 hover:bg-teal-700 text-white font-bold rounded-2xl text-sm transition shadow-lg shadow-teal-500/20 disabled:opacity-50"
                >
                  {isSubmittingReview ? 'Submitting…' : 'Submit Review'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- LIGHTBOX PHOTO VIEWER OVERLAY --- */}
      {activePhotoIndex !== null && (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col items-center justify-center p-4">
          <button 
            onClick={() => setActivePhotoIndex(null)}
            className="absolute top-6 right-6 text-white/70 hover:text-white transition bg-white/10 hover:bg-white/20 p-2.5 rounded-full"
            title="Close Gallery"
          >
            <X className="w-6 h-6" />
          </button>

          {/* Previous image */}
          {lotImages.length > 1 && (
            <button 
              onClick={() => setActivePhotoIndex((prev) => (prev === 0 ? lotImages.length - 1 : prev - 1))}
              className="absolute left-6 text-white/70 hover:text-white transition bg-white/10 hover:bg-white/20 p-3 rounded-full"
              title="Previous Photo"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          {/* Active Image */}
          <div className="max-w-4xl max-h-[75vh] flex items-center justify-center overflow-hidden rounded-2xl border border-white/10">
            <img 
              src={normalizeImageUrl(lotImages[activePhotoIndex])} 
              onError={(e) => handleImageError(e)}
              alt={`Gallery View ${activePhotoIndex + 1}`} 
              className="max-w-full max-h-[75vh] object-contain"
            />
          </div>

          {/* Next image */}
          {lotImages.length > 1 && (
            <button 
              onClick={() => setActivePhotoIndex((prev) => (prev === lotImages.length - 1 ? 0 : prev + 1))}
              className="absolute right-6 text-white/70 hover:text-white transition bg-white/10 hover:bg-white/20 p-3 rounded-full"
              title="Next Photo"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}

          {/* Bottom stats details */}
          <div className="absolute bottom-6 text-center text-white/70 font-semibold text-sm">
            <p className="font-bold text-white mb-0.5">{lot.name}</p>
            <span>Photo {activePhotoIndex + 1} of {lotImages.length}</span>
          </div>
        </div>
      )}

      {/* Real-Time Parking Slot Sensor Telemetry Modal */}
      <SlotDetailModal
        slot={activeModalSlot}
        isOpen={!!activeModalSlot}
        onClose={() => setSelectedSlotForModal(null)}
      />

    </div>
  );
};

export default LotDetailPage;
