import express from 'express';
import { getAllEnvSettings, updateEnvSettings, reloadServers } from '../../controllers/admin/envSettingController.js';
import { getServerEnv, updateServerEnv } from '../../controllers/admin/serverEnvController.js';
import { authMiddleware } from '../../core/auth/auth.middleware.js';
import { requireRoles } from '../../core/roles/role.middleware.js';

const router = express.Router();

router.use(authMiddleware);
// Main admins only: sub-admins must never read or change credentials
router.use(requireRoles('ADMIN'));

router.route('/')
    .get(getAllEnvSettings)
    .put(updateEnvSettings);

// Startup keys kept in Backend/.env (secrets masked, ENCRYPTION_KEY read-only).
router.route('/server')
    .get(getServerEnv)
    .put(updateServerEnv);

router.post('/reload', reloadServers);

export default router;
