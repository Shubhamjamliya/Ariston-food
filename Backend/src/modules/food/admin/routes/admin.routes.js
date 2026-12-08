import express from 'express';
import { AuthError } from '../../../../core/auth/errors.js';
import * as adminController from '../controllers/admin.controller.js';
import * as foodApprovalController from '../controllers/foodApproval.controller.js';
import * as addonsApprovalController from '../controllers/addonsApproval.controller.js';
import * as businessSettingsController from '../controllers/businessSettings.controller.js';
import * as feedbackExperienceController from '../controllers/feedbackExperience.controller.js';
import * as notificationBroadcastController from '../controllers/notificationBroadcast.controller.js';
import * as diningAdminController from '../../dining/controllers/diningAdmin.controller.js';
import * as diningBookingController from '../../dining/controllers/diningBooking.controller.js';
import * as orderController from '../../orders/controllers/order.controller.js';
import * as subAdminController from '../controllers/subAdmin.controller.js';
import { getAdminPageController, upsertAdminPageController } from '../controllers/pageContent.controller.js';
import * as systemConfigController from '../controllers/systemConfig.controller.js';
import { upload } from '../../../../middleware/upload.js';
import {
    listLoginPageImagesController,
    uploadLoginPageImagesController,
    reorderLoginPageImagesController,
    deleteLoginPageImageController
} from '../../landing/controllers/loginPageImage.controller.js';
import { enforceSubAdminPermissions } from '../middleware/subAdminPermission.middleware.js';
import { requireRoles } from '../../../../core/roles/role.middleware.js';
import { getUploadSettings, updateUploadSettings } from '../../../../controllers/admin/uploadSettingController.js';
import { operationalCounts, clearOperationalData } from '../../../../controllers/admin/operationalDataController.js';
import { getWalletReconciliation, getOrderReconciliation, repairOrderFinance, getLatestReconciliationReport, listReconciliationReports, runReconciliationNow } from '../../../../controllers/admin/paymentReconciliationController.js';
import * as otherPriceController from '../controllers/otherPrice.controller.js';
import * as comboOfferController from '../controllers/comboOffer.controller.js';
import * as bogoOfferController from '../controllers/bogoOffer.controller.js';
import * as deliveryReferralController from '../controllers/deliveryReferral.controller.js';
import * as diamondController from '../../diamond/controllers/diamond.controller.js';
import { marketplaceOnly } from '../../../../middleware/marketplaceOnly.js';

const router = express.Router();

// ----- Public Business Settings (No Admin Required) -----
router.get('/business-settings/public', businessSettingsController.getBusinessSettings);

const ADMIN_PORTAL_ROLES = new Set(['ADMIN', 'SUB_ADMIN']);

// Where uploads are stored: main admin only
const mainAdminOnly = requireRoles('ADMIN');

const requireAdmin = (req, _res, next) => {
    const user = req.user;
    const role = String(user?.role || '').toUpperCase();
    if (!user || !ADMIN_PORTAL_ROLES.has(role)) {
        return next(new AuthError('Admin access required'));
    }
    return next();
};

router.use(requireAdmin);
router.use(enforceSubAdminPermissions);

// ----- Developer Settings: clear operational data -----
router.get('/operational-data', mainAdminOnly, operationalCounts);
router.post('/operational-data/clear', mainAdminOnly, clearOperationalData);

// ----- Payment Reconciliation -----
router.get('/payments/reconciliation', mainAdminOnly, getWalletReconciliation);
router.get('/payments/reconciliation/orders', mainAdminOnly, getOrderReconciliation);
router.post('/payments/reconciliation/orders/:orderId/repair', mainAdminOnly, repairOrderFinance);
router.get('/payments/reconciliation/report/latest', mainAdminOnly, getLatestReconciliationReport);
router.get('/payments/reconciliation/reports', mainAdminOnly, listReconciliationReports);
router.post('/payments/reconciliation/run', mainAdminOnly, runReconciliationNow);

// ----- Image Setting -----
router.get('/upload-settings', mainAdminOnly, getUploadSettings);
router.put('/upload-settings', mainAdminOnly, updateUploadSettings);

// ----- Sub Admins (full ADMIN only — enforced in controller) -----
router.get('/sub-admins/permission-modules', subAdminController.getPermissionModules);
router.get('/sub-admins', subAdminController.listSubAdmins);
router.post('/sub-admins', subAdminController.createSubAdmin);
router.get('/sub-admins/:id', subAdminController.getSubAdminById);
router.patch('/sub-admins/:id', subAdminController.updateSubAdmin);
router.patch('/sub-admins/:id/status', subAdminController.updateSubAdminStatus);
router.patch('/sub-admins/:id/password', subAdminController.resetSubAdminPassword);
router.patch('/sub-admins/:id/permissions', subAdminController.updateSubAdminPermissions);
router.delete('/sub-admins/:id', subAdminController.deleteSubAdmin);

// ----- Broadcast Notifications -----
router.post('/notifications/broadcast', notificationBroadcastController.createBroadcastNotificationController);
router.get('/notifications/broadcast', notificationBroadcastController.getBroadcastNotificationsController);
router.get('/notifications/recipients-search', notificationBroadcastController.searchBroadcastRecipientsController);
router.delete('/notifications/broadcast/:id', notificationBroadcastController.deleteBroadcastNotificationController);

// ----- Customers -----
router.get('/customers', adminController.getCustomers);
router.get('/customers/:id', adminController.getCustomerById);
router.patch('/customers/:id/status', adminController.updateCustomerStatus);
router.patch('/customers/:id/cod-status', adminController.updateCustomerCodStatus);

// ----- Safety / Emergency Reports -----
router.get('/safety-emergency-reports', adminController.getSafetyEmergencyReports);
router.put('/safety-emergency-reports/:id/status', adminController.updateSafetyEmergencyStatus);
router.put('/safety-emergency-reports/:id/priority', adminController.updateSafetyEmergencyPriority);
router.delete('/safety-emergency-reports/:id', adminController.deleteSafetyEmergencyReport);

// ----- Support Tickets (users) -----
router.get('/support-tickets', adminController.getSupportTicketsController);
router.patch('/support-tickets/:id', adminController.updateSupportTicketController);
router.get('/global-search', adminController.globalSearch);
router.get('/restaurants/complaints', adminController.getRestaurantComplaints);
router.patch('/restaurants/complaints/:id', adminController.updateRestaurantComplaint);

// ----- Restaurants -----
router.get('/restaurants', adminController.getRestaurants);
router.get('/dashboard-stats', adminController.getDashboardStats);
router.get('/reports/restaurants', adminController.getRestaurantReport);
router.get('/reports/transactions', adminController.getTransactionReport);
router.get('/reports/tax', adminController.getTaxReport);
router.get('/reports/tax/:id', adminController.getTaxReportDetail);
// Pending restaurant approvals — marketplace-only (in single_vendor the restaurant is pre-seeded)
router.get('/restaurants/pending', marketplaceOnly, adminController.getPendingRestaurants);
router.get('/restaurants/reviews', adminController.getRestaurantReviews);
router.get('/restaurants/:id', adminController.getRestaurantById);
router.get('/restaurants/:id/analytics', adminController.getRestaurantAnalytics);
router.get('/restaurants/:id/menu', adminController.getRestaurantMenuById);
router.post('/restaurants', adminController.createRestaurant);
router.patch('/restaurants/:id', adminController.updateRestaurantById);
router.patch('/restaurants/:id/status', adminController.updateRestaurantStatus);
router.patch('/restaurants/:id/location', adminController.updateRestaurantLocation);
router.patch('/restaurants/:id/menu', adminController.updateRestaurantMenuById);
// Approve/reject — marketplace-only workflows
router.patch('/restaurants/:id/approve', marketplaceOnly, adminController.approveRestaurant);
router.patch('/restaurants/:id/reject', marketplaceOnly, adminController.rejectRestaurant);
router.delete('/restaurants/:id', adminController.deleteRestaurant);

// ----- Restaurant Commission — marketplace-only -----
router.get('/restaurant-commissions/bootstrap', marketplaceOnly, adminController.getRestaurantCommissionBootstrap);
router.get('/restaurant-commissions', marketplaceOnly, adminController.getRestaurantCommissions);
router.post('/restaurant-commissions', marketplaceOnly, adminController.createRestaurantCommission);
router.get('/restaurant-commissions/:id', marketplaceOnly, adminController.getRestaurantCommissionById);
router.patch('/restaurant-commissions/:id', marketplaceOnly, adminController.updateRestaurantCommission);
router.delete('/restaurant-commissions/:id', marketplaceOnly, adminController.deleteRestaurantCommission);
router.patch('/restaurant-commissions/:id/toggle', marketplaceOnly, adminController.toggleRestaurantCommissionStatus);

// ----- Categories -----
router.get('/categories', adminController.getCategories);
router.post('/categories', adminController.createCategory);
router.patch('/categories/:id', adminController.updateCategory);
router.delete('/categories/:id', adminController.deleteCategory);
router.patch('/categories/:id/toggle', adminController.toggleCategoryStatus);
router.patch('/categories/:id/approve', adminController.approveCategory);
router.patch('/categories/:id/reject', adminController.rejectCategory);
router.patch('/categories/:id/make-global', adminController.makeCategoryGlobal);

// ----- Restaurant Add-ons Approval -----
router.get('/addons', addonsApprovalController.getRestaurantAddons);
router.patch('/addons/:id', addonsApprovalController.updateRestaurantAddon);
router.patch('/addons/:id/approve', addonsApprovalController.approveRestaurantAddon);
router.patch('/addons/:id/reject', addonsApprovalController.rejectRestaurantAddon);

// ----- Foods -----
router.get('/foods', adminController.getFoods);
router.post('/foods', adminController.createFood);
router.patch('/foods/:id', adminController.updateFood);
router.delete('/foods/:id', adminController.deleteFood);

// ----- Pricing Management (Other Price markup rules) -----
router.get('/pricing/summary', otherPriceController.getPricingSummary);
router.get('/pricing/rules', otherPriceController.listPricingRules);
router.post('/pricing/rules/bulk-restaurant', otherPriceController.bulkUpsertRestaurantPricingRules);
router.post('/pricing/rules/bulk-menu-item', otherPriceController.bulkUpsertMenuItemPricingRules);
router.post('/pricing/rules', otherPriceController.upsertPricingRule);
router.delete('/pricing/rules/:id', otherPriceController.deletePricingRule);
router.post('/pricing/preview', otherPriceController.previewPricing);
router.get('/pricing/audits', otherPriceController.listPricingAudits);

// Food approval queue (pending items created by restaurants)
router.get('/foods/pending-approvals', foodApprovalController.getPendingFoodApprovals);
router.patch('/foods/:id/approve', foodApprovalController.approveFoodItemController);
router.patch('/foods/:id/reject', foodApprovalController.rejectFoodItemController);

// ----- Offers & Coupons -----
router.get('/offers', adminController.getAllOffers);
router.post('/offers', adminController.createAdminOffer);
router.put('/offers/:id', adminController.updateAdminOffer);
router.patch('/offers/:id/cart-visibility', adminController.updateAdminOfferCartVisibility);
router.delete('/offers/:id', adminController.deleteAdminOffer);

// ----- Combo Offers (home page slider) -----
router.get('/combo-offers', comboOfferController.listComboOffers);
router.get('/combo-offers/search-foods', comboOfferController.searchComboFoods);
router.post('/combo-offers', comboOfferController.createComboOffer);
router.post('/combo-offers/bulk', comboOfferController.bulkAddComboOffers);
router.post('/combo-offers/bulk-remove', comboOfferController.bulkRemoveComboOffers);
router.delete('/combo-offers/:id', comboOfferController.deleteComboOffer);
router.patch('/combo-offers/:id/order', comboOfferController.updateComboOrder);
router.patch('/combo-offers/:id/status', comboOfferController.toggleComboStatus);

// ----- Buy One Get One (BOGO) Offers -----
router.get('/bogo-offers', bogoOfferController.listBogoOffers);
router.get('/bogo-offers/search-foods', bogoOfferController.searchBogoFoods);
router.get('/bogo-offers/defaults', bogoOfferController.getBogoDefaults);
router.put('/bogo-offers/defaults', bogoOfferController.saveBogoDefaults);
router.post('/bogo-offers', bogoOfferController.createBogoOffer);
router.post('/bogo-offers/bulk', bogoOfferController.bulkAddBogoOffers);
router.post('/bogo-offers/bulk-remove', bogoOfferController.bulkRemoveBogoOffers);
router.post('/bogo-offers/by-filter/add', bogoOfferController.addBogoByFilter);
router.post('/bogo-offers/by-filter/remove', bogoOfferController.removeBogoByFilter);
router.get('/bogo-offers/restaurants',bogoOfferController.listBogoRestaurantsHandler);
router.post('/bogo-offers/restaurants/add', bogoOfferController.addBogoRestaurants);
router.post('/bogo-offers/restaurants/remove', bogoOfferController.removeBogoRestaurants);
router.delete('/bogo-offers/:id', bogoOfferController.deleteBogoOffer);
router.patch('/bogo-offers/:id/order', bogoOfferController.updateBogoOrder);
router.patch('/bogo-offers/:id/limit', bogoOfferController.updateBogoLimit);
router.patch('/bogo-offers/:id/status', bogoOfferController.toggleBogoStatus);

// ----- Feedback Experience (Admin) -----
router.get('/feedback-experiences', feedbackExperienceController.getFeedbackExperiences);
router.delete('/feedback-experiences/:id', feedbackExperienceController.deleteFeedbackExperience);

// ----- Fee Settings -----
router.get('/fee-settings', adminController.getFeeSettings);
router.put('/fee-settings', adminController.createOrUpdateFeeSettings);

// ----- Referral Settings -----
router.get('/referral-settings', adminController.getReferralSettings);
router.put('/referral-settings', adminController.createOrUpdateReferralSettings);

// ----- Delivery Boy Refer & Earn -----
router.get('/delivery-referral/settings', deliveryReferralController.getDeliveryReferralSettingsController);
router.put('/delivery-referral/settings', deliveryReferralController.saveDeliveryReferralSettingsController);
router.get('/delivery-referral/referrals', deliveryReferralController.listDeliveryReferralsController);

// ----- Ariston Cafe Diamond membership -----
router.get('/diamond/settings', diamondController.getAdminDiamondSettingsController);
router.put('/diamond/settings', diamondController.saveAdminDiamondSettingsController);
router.get('/diamond/members', diamondController.listDiamondMembersController);

// ----- Business Settings -----
router.get('/business-settings/public', businessSettingsController.getBusinessSettings); // Public endpoint
router.get('/business-settings', businessSettingsController.getBusinessSettings);
router.patch('/business-settings', upload.fields([
    { name: 'logo', maxCount: 1 },
    { name: 'favicon', maxCount: 1 }
]), businessSettingsController.updateBusinessSettings);
router.patch('/business-settings/platform-mode', businessSettingsController.updatePlatformModeController);
router.get('/business-settings/themes', businessSettingsController.getAppThemesController);
router.patch('/business-settings/themes', businessSettingsController.updateAppThemesController);

// ----- Login Page Images (user / restaurant / delivery) -----
router.get('/login-pages/:appType/images', listLoginPageImagesController);
router.post('/login-pages/:appType/images', upload.array('files'), uploadLoginPageImagesController);
router.patch('/login-pages/:appType/images/order', reorderLoginPageImagesController);
router.delete('/login-pages/:appType/images/:id', deleteLoginPageImageController);

// ----- Delivery Cash Limit -----
router.get('/delivery-cash-limit', adminController.getDeliveryCashLimit);
router.patch('/delivery-cash-limit', adminController.updateDeliveryCashLimit);

// ----- Top Restaurants (per zone + type) -----
router.get('/top-restaurants', adminController.getTopRestaurants);
router.put('/top-restaurants', adminController.saveTopRestaurants);

// ----- Archived / Deleted Accounts -----
router.get('/archived-accounts', adminController.getArchivedAccounts);

// ----- Delivery Emergency Help -----
router.get('/delivery-emergency-help', adminController.getEmergencyHelp);
router.put('/delivery-emergency-help', adminController.createOrUpdateEmergencyHelp);

// ----- Withdrawals (admin) — vendor payouts are marketplace-only -----
// Restaurant vendor withdrawals only make sense when there are independent vendors
router.get('/withdrawals', marketplaceOnly, adminController.getWithdrawals);
router.patch('/withdrawals/:id', marketplaceOnly, adminController.updateWithdrawalStatus);
// Delivery-partner withdrawals are operational in both modes
router.get('/delivery/withdrawals', adminController.getDeliveryWithdrawals);
router.patch('/delivery/withdrawals/:id', adminController.updateDeliveryWithdrawalStatus);
router.get('/delivery/cash-limit-settlements', adminController.getCashLimitSettlements);
router.get('/delivery/cash-confirmations', adminController.getCashConfirmations);
router.patch('/delivery/cash-limit-settlements/:id', adminController.updateCashLimitSettlement);

// ----- Delivery partners & general -----
router.get('/delivery/join-requests', adminController.getDeliveryJoinRequests);
router.get('/delivery/wallets', adminController.getDeliveryWallets);
router.get('/delivery/bonus-transactions', adminController.getDeliveryPartnerBonusTransactions);
router.get('/delivery/earnings', adminController.getDeliveryEarnings);
router.post('/delivery/bonus', adminController.addDeliveryPartnerBonus);
router.get('/delivery/commission-rules', adminController.getDeliveryCommissionRules);
router.post('/delivery/commission-rules', adminController.createDeliveryCommissionRule);
router.patch('/delivery/commission-rules/:id', adminController.updateDeliveryCommissionRule);
router.delete('/delivery/commission-rules/:id', adminController.deleteDeliveryCommissionRule);
router.patch('/delivery/commission-rules/:id/status', adminController.toggleDeliveryCommissionRuleStatus);
router.get('/delivery/reviews', adminController.getDeliverymanReviews);
router.get('/contact-messages', adminController.getContactMessages);
router.get('/delivery/earning-addons', adminController.getEarningAddons);
router.post('/delivery/earning-addons', adminController.createEarningAddon);
router.patch('/delivery/earning-addons/:id', adminController.updateEarningAddon);
router.delete('/delivery/earning-addons/:id', adminController.deleteEarningAddon);
router.patch('/delivery/earning-addons/:id/status', adminController.toggleEarningAddonStatus);
router.get('/delivery/earning-addon-history', adminController.getEarningAddonHistory);
router.post('/delivery/earning-addon-history/:id/credit', adminController.creditEarningToWallet);
router.post('/delivery/earning-addon-history/:id/cancel', adminController.cancelEarningAddonHistory);
router.post('/delivery/earning-addon-completions/check', adminController.checkEarningAddonCompletions);
router.get('/delivery/support-tickets/stats', adminController.getSupportTicketStats);
router.get('/delivery/support-tickets', adminController.getSupportTickets);
router.patch('/delivery/support-tickets/:id', adminController.updateSupportTicket);
router.get('/delivery/partners', adminController.getDeliveryPartners);
router.get('/delivery/:id', adminController.getDeliveryPartnerById);
router.patch('/delivery/:id/approve', adminController.approveDeliveryPartner);
router.patch('/delivery/:id/reject', adminController.rejectDeliveryPartner);

// ----- Zones -----
router.get('/zones', adminController.getZones);
router.get('/zones/:id', adminController.getZoneById);
router.post('/zones', adminController.createZone);
router.patch('/zones/:id', adminController.updateZone);
router.delete('/zones/:id', adminController.deleteZone);

// ----- Dining -----
router.get('/dining/categories', diningAdminController.getDiningCategories);
router.post('/dining/categories', diningAdminController.createDiningCategory);
router.patch('/dining/categories/:id', diningAdminController.updateDiningCategory);
router.delete('/dining/categories/:id', diningAdminController.deleteDiningCategory);
router.get('/dining/restaurants', diningAdminController.getDiningRestaurants);
router.patch('/dining/restaurants/:restaurantId', diningAdminController.updateDiningRestaurant);
router.get('/dining/requests', diningAdminController.listAllDiningRequests);
router.patch('/dining/requests/:id/approve', diningAdminController.approveDiningRequest);
router.patch('/dining/requests/:id/reject', diningAdminController.rejectDiningRequest);
router.get('/dining/restaurants/:restaurantId/tables', diningBookingController.listTablesController);
router.post('/dining/restaurants/:restaurantId/tables', diningBookingController.createTableController);
router.patch('/dining/restaurants/:restaurantId/tables/:tableId', diningBookingController.updateTableController);
router.delete('/dining/restaurants/:restaurantId/tables/:tableId', diningBookingController.deleteTableController);
router.get('/dining/restaurants/:restaurantId/schedule', diningBookingController.getScheduleController);
router.put('/dining/restaurants/:restaurantId/schedule', diningBookingController.upsertScheduleController);
router.get('/dining/restaurants/:restaurantId/board', diningBookingController.getReservationsBoardController);
router.post('/dining/bookings', diningBookingController.createStaffBookingController);
router.patch('/dining/bookings/:bookingId/status', diningBookingController.updateBookingStatusController);
router.patch('/dining/bookings/:bookingId/move-table', diningBookingController.moveBookingTableController);
router.patch('/dining/bookings/:bookingId/bill-status', diningBookingController.updateBillStatusController);
router.get('/dining/settings', diningBookingController.getAdminDiningSettingsController);
router.put('/dining/settings', diningBookingController.updateAdminDiningSettingsController);
router.get('/dining/settings/audit-logs', diningBookingController.listDiningSettingsAuditLogsController);

// ----- Orders -----
router.get('/orders', orderController.listOrdersAdminController);
// Must stay above '/orders/:orderId' so "payment-recovery" is not treated as an order id.
router.get('/orders/payment-recovery', orderController.listPaymentRecoveryAdminController);
router.get('/orders/pending-refunds', orderController.listPendingRefundsAdminController);
router.post('/orders/payment-recovery/:id/retry-refund', orderController.retryPaymentRecoveryRefundAdminController);
router.post('/orders/:orderId/refund', adminController.processRefund);
router.get('/orders/:orderId', orderController.getOrderByIdAdminController);
router.delete('/orders/:orderId', orderController.deleteOrderAdminController);
router.patch('/orders/:orderId/accept', orderController.acceptOrderAdminController);
router.patch('/orders/:orderId/reject', orderController.rejectOrderAdminController);
router.patch('/orders/:orderId/statuses', orderController.updateOrderStatusesAdminController);
router.get('/orders/:orderId/assignable-partners', orderController.listAssignablePartnersAdminController);
router.patch('/orders/:orderId/assign-partner', orderController.assignDeliveryPartnerController);

// ----- CMS Pages (About + legal) -----
router.get('/pages-social-media/:key', getAdminPageController);
router.put('/pages-social-media/:key', upsertAdminPageController);

router.get('/sidebar-badges', adminController.getSidebarBadges);
router.get('/notifications/fssai-expired', adminController.getExpiredFssaiNotifications);

// ----- Customization Settings -----
router.get('/customization-settings', systemConfigController.getCustomizationSettings);
router.patch('/customization-settings', systemConfigController.updateCustomizationSettings);
router.get('/customization-settings/takeaway-cod', systemConfigController.getTakeawayCodStatus);

// ----- Restaurant Settings -----
router.get('/restaurant-settings', systemConfigController.getRestaurantSettings);
router.patch('/restaurant-settings', systemConfigController.updateRestaurantSettings);

export default router;
