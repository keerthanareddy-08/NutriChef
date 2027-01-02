const express = require('express');
const { authMiddleware } = require('../middleware/authMiddleware');
const { getAccount, updateAccount } = require('../controllers/accountController');

const router = express.Router();

router.use(authMiddleware);
router.get('/', getAccount);
router.put('/', updateAccount);

module.exports = router;
