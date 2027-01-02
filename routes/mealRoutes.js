const express = require('express');
const { authMiddleware } = require('../middleware/authMiddleware');
const { logMeal, getMeals, deleteMeal } = require('../controllers/mealController');

const router = express.Router();

router.use(authMiddleware);
router.post('/', logMeal);
router.get('/', getMeals);
router.delete('/:id', deleteMeal);

module.exports = router;
