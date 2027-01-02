# NutriChef — AI-Powered Personalized Nutrition & Meal Recommendation Website

NutriChef is a full-stack AI/ML engineering mini-project designed to help users cook nutritious, balanced meals using the ingredients already available in their kitchen. It combines computer-vision ingredient scanning (Google Gemini Vision), personalized Mifflin-St Jeor nutrition calculations, a 210+ unique recipe database, context-aware daily meal planning, saved recipe persistence, and an optional browser-based voice assistant.

---

## Key Features

- **Modern Responsive UI**: Custom culinary wellness design (`#FFF9F0`, `#FFFCF7`, `#FFF1E6`, `#4F8A10`, `#0F4D2E`, `#F59E0B`, `#EAF4E2`) across landing, auth, dashboard, account, and saved recipes pages.
- **Full Authentication**: Sign up with profile metrics, bcrypt password hashing, JWT authentication, protected REST routes & pages, account editing, password change, and token-based forgot/reset password flow.
- **Personalized Nutrition Targets (Mifflin-St Jeor)**:
  - Male BMR = `(10 × weight kg) + (6.25 × height cm) − (5 × age) + 5`
  - Female BMR = `(10 × weight kg) + (6.25 × height cm) − (5 × age) − 161`
  - Daily Calories = `BMR × 1.45`
  - Protein = `1.0 g × weight kg`, Fat = `28% of calories / 9`, Carbs = remaining calories `/ 4`, Fiber = `14 g per 1000 kcal`
  - Uses fallback defaults (age 25, 60 kg, 165 cm) only when profile fields are missing.
- **Automatic Meal-Period Detection**:
  - `5:00 AM – 10:59 AM`: Breakfast
  - `11:00 AM – 3:59 PM`: Lunch
  - `4:00 PM onwards`: Dinner
- **Smart Daily Meal Logic (Cases 1–4)**:
  - **Breakfast login**: Scans ingredients, recommends breakfast + plans lunch and dinner.
  - **First login at lunch**: Asks what you had for breakfast, estimates nutrients, updates daily totals, then recommends lunch and dinner based on remaining macros.
  - **First login at dinner**: Asks for breakfast and lunch, accounts for both, then balances dinner.
  - **Repeat logins same day**: Retrieves the existing plan for `(user_id, date)` without regenerating or duplicating meals.
- **AI Ingredient Recognition (Gemini Vision)**: Upload JPG, JPEG, PNG, or WEBP photos (up to 8 MB). Returns structured ingredient names when `GEMINI_API_KEY` is configured, and gracefully prompts for manual ingredient entry when unavailable (never fabricates detections).
- **210 Unique Recipes**: Diverse Indian & global breakfast (55), lunch (60), dinner (55), and healthy snack (40) dishes with real ingredient lists, prep times, instructions, dietary tags, and macro breakdowns.
- **Multi-Factor Recommendation Engine**: Balances available ingredient overlap, current meal period, dietary preference, recent variety, and remaining calories, protein, carbs, fat, and fiber.
- **Saved Recipes & Recipe Explorer**: Persist favorites in SQLite per user, plus search and filter all 210+ recipes.
- **Opt-In Voice Assistant**: Uses Web Speech API (`SpeechRecognition` & `speechSynthesis`) strictly after the user clicks the microphone button, plus clickable quick question chips.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | HTML5, CSS3, Vanilla JavaScript, Fetch API, Web Speech API |
| **Backend** | Node.js (v24+), Express.js, REST API |
| **Database** | SQLite (via built-in `node:sqlite` `DatabaseSync` with WAL mode & foreign keys) |
| **Auth & Security** | `bcryptjs`, `jsonwebtoken`, `express-rate-limit`, Multer file validation |
| **AI / Vision** | Google Gemini Vision (`@google/genai`, default model `gemini-3.5-flash-lite`) |

---

## Folder Structure

```text
NutriChef/
├── server.js
├── package.json
├── .env.example
├── .gitignore
├── README.md
├── config/
│   └── database.js
├── controllers/
│   ├── authController.js
│   ├── accountController.js
│   ├── mealController.js
│   ├── recommendationController.js
│   └── ingredientController.js
├── routes/
│   ├── authRoutes.js
│   ├── accountRoutes.js
│   ├── mealRoutes.js
│   ├── recommendationRoutes.js
│   └── recipeRoutes.js
├── middleware/
│   └── authMiddleware.js
├── services/
│   ├── nutritionService.js
│   ├── recommendationService.js
│   └── ingredientRecognitionService.js
├── data/
│   ├── recipes.json
│   └── nutrichef.db          (auto-created on server start)
├── scripts/
│   ├── recipes_breakfast.js
│   ├── recipes_lunch.js
│   ├── recipes_dinner.js
│   ├── recipes_snacks.js
│   └── seedRecipes.js
├── tests/
│   └── api.test.js
├── uploads/                  (temporary image upload buffer, auto-cleaned)
└── public/
    ├── index.html
    ├── login.html
    ├── signup.html
    ├── home.html
    ├── account.html
    ├── saved-recipes.html
    ├── css/style.css
    ├── js/
    │   ├── api.js
    │   ├── auth.js
    │   ├── home.js
    │   ├── account.js
    │   └── saved-recipes.js
    └── assets/images/
        ├── hero-meal.jpg
        ├── about-kitchen.jpg
        └── meal-showcase.jpg
```

---

## Setup & Installation

### Prerequisites
- **Node.js v22.5+ (v24 recommended)** — uses built-in `node:sqlite` (zero native C++ build issues!).

### 1. Install Dependencies
```bash
cd NutriChef
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env`:
```bash
cp .env.example .env
```

Edit `.env` with your values:
```env
PORT=3000
NODE_ENV=development
JWT_SECRET=your_long_random_secret_string
JWT_EXPIRES_IN=7d
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
DB_PATH=./data/nutrichef.db
RESET_TOKEN_EXPIRES_MINUTES=30
```

> **Note:** Leaving `GEMINI_API_KEY` blank is completely safe — NutriChef will display a clear setup tip and allow manual ingredient entry.

### 3. Seed the Recipe Database
The server automatically initializes SQLite tables and seeds all 210 recipes on startup. You can also run it manually anytime:
```bash
npm run seed
```

### 4. Start the Server
```bash
npm start
```
For auto-reload during development:
```bash
npm run dev
```
Open your browser at **http://localhost:3000**.

### 5. Run Automated Tests
```bash
npm test
```

---

## Configuring Google Gemini Vision API

1. Visit [Google AI Studio](https://aistudio.google.com/app/apikey).
2. Create an API key.
3. Paste it into `.env`:
   ```env
   GEMINI_API_KEY=AIzaSy...
   GEMINI_MODEL=gemini-3.5-flash-lite
   ```
4. Restart the server (`npm start`).
5. On the Dashboard, the **Ingredient Scanner** badge will switch from `Manual Mode` to `Gemini Vision Ready`.

API keys are strictly kept on the backend and never exposed to the browser.

---

## REST API Endpoints

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| POST | `/api/auth/signup` | Public | Register user & profile |
| POST | `/api/auth/login` | Public | Login & issue JWT |
| POST | `/api/auth/forgot-password` | Public | Generate secure reset token |
| POST | `/api/auth/reset-password` | Public | Reset password using token |
| GET | `/api/account` | JWT | Fetch profile & targets |
| PUT | `/api/account` | JWT | Update profile / password |
| GET | `/api/home` | JWT | Dashboard state, meal slot, targets, plan |
| POST | `/api/meals` | JWT | Log consumed meal (recipe, estimate, or manual) |
| GET | `/api/meals` | JWT | List meals (by `?date=` or history) |
| DELETE | `/api/meals/:id` | JWT | Delete a logged meal |
| POST | `/api/ingredients/analyze` | JWT | Analyze uploaded ingredient image via Gemini Vision |
| POST | `/api/meals/analyze-plate` | JWT | Estimate calories, macros, micronutrients & portions from a meal plate photo |
| POST | `/api/recommend` | JWT | Generate/update daily meal plan |
| GET | `/api/recommendations` | JWT | Retrieve existing daily plan |
| GET | `/api/recipes` | Public | Search & filter recipes |
| GET | `/api/recipes/count` | Public | Count recipes by category & diet |
| GET | `/api/recipes/:id` | Public | Recipe details |
| GET | `/api/saved-recipes` | JWT | List user's saved recipes |
| POST | `/api/saved-recipes` | JWT | Save a recipe |
| DELETE | `/api/saved-recipes/:id` | JWT | Remove a saved recipe |

---

## Troubleshooting

- **`node:sqlite` not found**: Upgrade to Node.js v22.5+ or v24 LTS (`node -v`).
- **AI says `GEMINI_API_KEY is not configured`**: Ensure `.env` exists in the `NutriChef/` root directory, contains a valid `GEMINI_API_KEY=...`, and restart `npm start`.
- **Voice recognition not working**: Web Speech Recognition requires Chromium-based browsers (Chrome/Edge) and microphone permission. Clickable quick-question buttons work in all browsers.
- **Forgot password in development**: Since SMTP email delivery is not configured by default, the reset token is shown directly inside the Reset Password panel when `NODE_ENV=development`.
- **Port 3000 already in use**: Change `PORT=3001` in `.env` and restart.
