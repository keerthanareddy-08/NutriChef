const express = require('express');
const { authMiddleware } = require('../middleware/authMiddleware');
const {
  recommendMeals,
  getRecommendations
} = require('../controllers/recommendationController');

const router = express.Router();

router.post('/recommend', authMiddleware, recommendMeals);
router.get('/recommendations', authMiddleware, getRecommendations);

module.exports = router;
