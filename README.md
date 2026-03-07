# Autriv

https://apps.apple.com/jp/app/autriv/id6757311791?l=en-US

**Autriv** is a next-generation fitness and nutrition companion designed to replace friction with intelligence. By leveraging multimodal AI (Vision + LLM), it allows users to effortlessly track their nutrition by simply taking photos or describing meals, and provides an adaptive workout engine that evolves with a user's progress.

## 🚀 Features

### 🍎 AI-Powered Nutrition Tracking
- **Vision Analysis**: Snap a photo of any meal. Trueform uses GPT-4o Vision to identify ingredients, estimate portion sizes (volumetrics), and calculate macros.
- **Natural Language Logging**: simply speak or type "Chicken and rice with broccoli", and the app parses it into structural nutritional data.
- **Smart Fallbacks**: Automatically cross-references AI estimates with verifiable data from **OpenFoodFacts** and internal databases.
- **History & Favorites**: Smart caching of recent meals for one-tap logging.

### 🏋️ Adaptive Workout Engine
- **Dynamic Plans**: Follow structured programs (e.g., "Anabolic Foundation") that track your progress.
- **Workout Generator**: Generate custom workouts on the fly based on available time and equipment.
- **Progressive Overload**: Automatically tracks sets, reps, and RPE to ensure consistent gains.

### 📊 Data & Analytics
- **Visualizations**: Beautiful, animated charts for weight trends, macro adherence, and workout consistency using `react-native-gifted-charts`.
- **Premium UX**: 60fps animations with `react-native-reanimated` and `Skia` for a fluid, native feel.

## 🛠 Tech Stack

- **Mobile Framework**: React Native (0.81) / Expo (SDK 54)
- **Language**: JavaScript / TypeScript
- **Backend**: Supabase (PostgreSQL, Auth, Realtime)
- **AI & Compute**: Supabase Edge Functions (routing to OpenAI GPT-4o)
- **State/Storage**: React Context + AsyncStorage (Offline-first architecture)
- **UI Libraries**:
  - `react-native-reanimated`
  - `@shopify/react-native-skia`
  - `react-native-paper`

## 🏁 Getting Started

### Prerequisites
- Node.js
- Expo CLI (`npm install -g expo-cli`)
- iOS Simulator or Android Emulator (or a physical device with Expo Go)

### Installation

1. **Clone the repository**
   ```bash
   ```bash
   git clone https://github.com/autriv/autriv.git
   cd autriv
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Environment Setup**
   Create a `.env` file in the root directory with your Supabase and App credentials:
   ```env
   SUPABASE_URL=your_supabase_url
   SUPABASE_ANON_KEY=your_supabase_anon_key
   ```
   *(Note: See `.env.example` if available)*

4. **Run the Project**
   ```bash
   npx expo start
   ```
   - Press `i` to run on iOS Simulator
   - Press `a` to run on Android Emulator
   - Scan QR code with Expo Go on physical device

## 📂 Project Structure

- **/screens**: Main application screens (Nutrition, Training, Profile, etc.)
- **/components**: Reusable UI components.
- **/services**: Core business logic and external API handlers (AI Service, Food Database, etc.).
- **/supabase**: Edge functions and database types.
- **/context**: Global state management (UserContext, etc.).
- **/assets**: Static images and fonts.

## 🤝 Contribution

This project is currently in active development.

---
*Built by [Jackson Hemopo](https://github.com/jaxhemopo)*

