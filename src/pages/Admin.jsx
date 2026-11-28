import { useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { Check, Edit2, Trash2, X } from "lucide-react";
import { db } from "../firebase";

const CATEGORY_LIST = [
  "Faith",
  "Prayer",
  "Mercy",
  "Warning",
  "Patience",
  "Guidance",
  "Hereafter",
  "Charity",
  "Prophets",
  "Forgiveness",
  "Motivation",
  "Loneliness",
  "Peace",
  "Sadness",
  "Gratitude",
  "Hope",
  "Healing",
  "Hardship",
  "Love",
  "Justice",
  "Wisdom",
  "Anxiety",
  "Joy",
  "Reflection",
  "Trust",
];

const FALLBACK_IMAGE =
  "https://images.unsplash.com/photo-1572949645841-094f3a9c4c94";

const getAddedTime = (verse) => {
  const timestamp = verse.createdAt ?? verse.timestamp;
  if (typeof timestamp?.toMillis === "function") return timestamp.toMillis();
  if (timestamp instanceof Date) return timestamp.getTime();
  const parsed = Date.parse(timestamp);
  return Number.isNaN(parsed) ? 0 : parsed;
};

export default function Admin() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [loginError, setLoginError] = useState("");
  const [sura, setSura] = useState("");
  const [ayat, setAyat] = useState("");
  const [loading, setLoading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [pendingVerse, setPendingVerse] = useState(null);
  const [versesList, setVersesList] = useState([]);
  const [filterCategory, setFilterCategory] = useState("All");
  const [categories, setCategories] = useState(["All"]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editCategoryVal, setEditCategoryVal] = useState("");

  const fetchVersesList = async () => {
    setListLoading(true);
    setListError("");
    try {
      const querySnapshot = await getDocs(collection(db, "verses"));
      const versesArray = querySnapshot.docs.map((verseDoc) => ({
        id: verseDoc.id,
        ...verseDoc.data(),
      })).sort((a, b) => getAddedTime(b) - getAddedTime(a));
      setVersesList(versesArray);
      setCategories([
        "All",
        ...new Set(versesArray.map((verse) => verse.category).filter(Boolean)),
      ]);
    } catch (error) {
      console.error("Error fetching verses list:", error);
      setListError(error.message || "Unable to load verses.");
    } finally {
      setListLoading(false);
    }
  };

  const handleLogin = (event) => {
    event.preventDefault();
    const correctPassword = import.meta.env.VITE_ADMIN_PASSWORD;

    if (!correctPassword) {
      setLoginError("Admin password is not configured.");
      return;
    }

    if (passwordInput === correctPassword) {
      setIsAuthenticated(true);
      setPasswordInput("");
      setLoginError("");
      fetchVersesList();
    } else {
      setLoginError("Incorrect password.");
    }
  };

  const handlePreviewVerse = async (event) => {
    event.preventDefault();
    setMessage("");
    setPendingVerse(null);

    const suraNumber = Number(sura);
    const ayatNumber = Number(ayat);
    if (
      !Number.isInteger(suraNumber) ||
      suraNumber < 1 ||
      suraNumber > 114 ||
      !Number.isInteger(ayatNumber) ||
      ayatNumber < 1
    ) {
      setMessage("Enter a valid Surah (1-114) and Ayah number.");
      return;
    }

    setPreviewLoading(true);
    try {
      const quranResponse = await fetch(
        `https://api.alquran.cloud/v1/ayah/${suraNumber}:${ayatNumber}/editions/quran-indopak,en.asad,bn.bengali`,
      );
      if (!quranResponse.ok) {
        throw new Error("Unable to fetch the verse.");
      }

      const quranData = await quranResponse.json();
      if (quranData.code !== 200 || !Array.isArray(quranData.data) || quranData.data.length < 3) {
        throw new Error("Verse not found. Check the Surah and Ayah numbers.");
      }

      const [arabicData, englishData, banglaData] = quranData.data;
      const audioResponse = await fetch(
        `https://api.alquran.cloud/v1/ayah/${suraNumber}:${ayatNumber}/ar.alafasy`,
      );
      if (!audioResponse.ok) {
        throw new Error("Unable to fetch verse audio.");
      }
      const audioData = await audioResponse.json();
      if (audioData.code !== 200 || !audioData.data?.audio) {
        throw new Error("Audio is not available for this verse.");
      }

      const prompt = `Analyze this Quranic verse translation: "${englishData.text}".
Return a valid JSON object with exactly two keys:
1. "category": Choose EXACTLY ONE category from this list: ${JSON.stringify(CATEGORY_LIST)}.
2. "image_keyword": Provide a 1-3 word specific visual search term for Unsplash. Prefer minimal Islamic/spiritual aesthetics or peaceful nature. Avoid human faces, animals, or busy modern objects.`;

      const geminiResponse = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${import.meta.env.VITE_GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: "application/json" },
          }),
        },
      );
      if (!geminiResponse.ok) {
        throw new Error("Gemini API request failed while suggesting a category.");
      }

      const geminiData = await geminiResponse.json();
      const aiText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text
        ?.replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();
      if (!aiText) {
        throw new Error("Gemini did not return a category and image keyword.");
      }

      const aiResponse = JSON.parse(aiText);
      if (
        !CATEGORY_LIST.includes(aiResponse.category) ||
        typeof aiResponse.image_keyword !== "string"
      ) {
        throw new Error("Gemini returned an invalid category or image keyword.");
      }

      setPendingVerse({
        sura: suraNumber,
        suraName: arabicData.surah.englishName,
        ayat: ayatNumber,
        arabic_indopak: arabicData.text,
        english: englishData.text,
        bangla: banglaData.text,
        audio: audioData.data.audio,
        category: aiResponse.category,
        image_keyword: aiResponse.image_keyword,
      });
    } catch (error) {
      console.error("Error fetching verse preview:", error);
      setMessage(`Error: ${error.message || "Unable to fetch verse preview."}`);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleAddVerse = async () => {
    if (!pendingVerse) return;
    setMessage("");
    setLoading(true);

    try {
      const unsplashResponse = await fetch(
        `https://api.unsplash.com/photos/random?query=${encodeURIComponent(pendingVerse.image_keyword)}&orientation=landscape&client_id=${import.meta.env.VITE_UNSPLASH_ACCESS_KEY}`,
      );
      if (!unsplashResponse.ok) {
        throw new Error("Unsplash API request failed.");
      }
      const unsplashData = await unsplashResponse.json();
      const verseData = { ...pendingVerse };
      delete verseData.image_keyword;
      const verse = {
        ...verseData,
        bg_image: unsplashData.urls?.regular || FALLBACK_IMAGE,
        theme_color: unsplashData.color || "#10b981",
        createdAt: serverTimestamp(),
      };

      await addDoc(collection(db, "verses"), verse);
      setPendingVerse(null);
      setSura("");
      setAyat("");
      await fetchVersesList();
      setMessage("Success! Verse added to the database.");
    } catch (error) {
      console.error("Error adding verse:", error);
      setMessage(`Error: ${error.message || "Unable to add verse."}`);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Are you sure you want to delete this verse?")) {
      return;
    }

    try {
      await deleteDoc(doc(db, "verses", id));
      await fetchVersesList();
    } catch (error) {
      console.error("Error deleting verse:", error);
      setListError(error.message || "Failed to delete verse.");
    }
  };

  const handleUpdateCategory = async (id) => {
    try {
      await updateDoc(doc(db, "verses", id), { category: editCategoryVal });
      setEditingId(null);
      await fetchVersesList();
    } catch (error) {
      console.error("Error updating category:", error);
      setListError(error.message || "Failed to update category.");
    }
  };

  const filteredVerses =
    filterCategory === "All"
      ? versesList
      : versesList.filter((verse) => verse.category === filterCategory);

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-900 text-white p-6 pt-20">
        <div className="max-w-sm w-full bg-gray-800 p-8 rounded-2xl shadow-xl text-center border border-gray-700">
          <h2 className="text-2xl font-bold mb-2 text-emerald-400">Admin Area</h2>
          <p className="text-gray-400 text-sm mb-8">
            Enter the secret key to manage verses.
          </p>
          <form onSubmit={handleLogin} className="flex flex-col gap-4">
            <label htmlFor="admin-password" className="sr-only">
              Admin password
            </label>
            <input
              id="admin-password"
              type="password"
              value={passwordInput}
              onChange={(event) => setPasswordInput(event.target.value)}
              autoComplete="current-password"
              required
              className="w-full px-4 py-3 bg-gray-900 border border-gray-700 rounded-lg outline-none focus:border-emerald-500"
              placeholder="Admin password"
            />
            <button
              type="submit"
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 rounded-lg font-bold transition-all"
            >
              Unlock Access
            </button>
          </form>
          {loginError && (
            <p className="mt-4 text-sm text-red-400" role="alert">
              {loginError}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 pt-24 pb-20 text-gray-900 dark:text-white px-4">
      <div className="max-w-7xl mx-auto space-y-10">
        <section className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700 max-w-2xl mx-auto">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              Add New Verse
            </h2>
            <button
              onClick={() => setIsAuthenticated(false)}
              className="text-xs text-gray-500 hover:text-red-500 transition-colors"
            >
              Lock
            </button>
          </div>
          <form onSubmit={handlePreviewVerse} className="flex flex-col gap-4">
            <label htmlFor="sura-number" className="sr-only">
              Surah number
            </label>
            <input
              id="sura-number"
              type="number"
              min="1"
              max="114"
              placeholder="Surah Number (1-114)"
              value={sura}
              onChange={(event) => {
                setSura(event.target.value);
                setPendingVerse(null);
              }}
              required
              className="p-3 border rounded-lg bg-gray-50 dark:bg-gray-900 dark:border-gray-700 outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <label htmlFor="ayat-number" className="sr-only">
              Ayah number
            </label>
            <input
              id="ayat-number"
              type="number"
              min="1"
              placeholder="Ayah Number"
              value={ayat}
              onChange={(event) => {
                setAyat(event.target.value);
                setPendingVerse(null);
              }}
              required
              className="p-3 border rounded-lg bg-gray-50 dark:bg-gray-900 dark:border-gray-700 outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="submit"
              disabled={previewLoading || loading}
              className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:bg-gray-500 rounded-lg font-bold transition-all"
            >
              {previewLoading ? "Loading verse..." : "Show Verse Preview"}
            </button>
          </form>
          {pendingVerse && (
            <div className="mt-6 space-y-4 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
              <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                {pendingVerse.suraName} — {pendingVerse.sura}:{pendingVerse.ayat}
              </p>
              <p
                className="text-right text-2xl leading-loose"
                dir="rtl"
                lang="ar"
              >
                {pendingVerse.arabic_indopak}
              </p>
              <p className="leading-relaxed">{pendingVerse.bangla}</p>
              <div className="flex flex-col gap-2 text-left">
                <label
                  htmlFor="preview-category"
                  className="text-sm font-semibold"
                >
                  Category
                </label>
                <select
                  id="preview-category"
                  value={pendingVerse.category}
                  onChange={(event) =>
                    setPendingVerse((currentVerse) => ({
                      ...currentVerse,
                      category: event.target.value,
                    }))
                  }
                  disabled={loading}
                  className="p-3 border rounded-lg bg-gray-50 dark:bg-gray-900 dark:border-gray-700 outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {CATEGORY_LIST.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </div>
              <audio
                controls
                preload="none"
                src={pendingVerse.audio}
                className="w-full"
              >
                Your browser does not support audio playback.
              </audio>
              <button
                type="button"
                onClick={handleAddVerse}
                disabled={loading}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:bg-gray-500 rounded-lg font-bold transition-all"
              >
                {loading ? "Adding to database..." : "Add to Database"}
              </button>
            </div>
          )}
          {message && (
            <p className="text-center font-medium mt-4 text-sm" role="status">
              {message}
            </p>
          )}
        </section>

        <section className="bg-white dark:bg-gray-800 p-6 md:p-8 rounded-2xl shadow-sm border border-gray-200 dark:border-gray-700">
          <div className="flex flex-col md:flex-row justify-between items-center mb-6 gap-4">
            <h2 className="text-2xl font-bold text-gray-800 dark:text-white">
              Manage Verses ({filteredVerses.length})
            </h2>
            <label htmlFor="category-filter" className="sr-only">
              Filter by category
            </label>
            <select
              id="category-filter"
              value={filterCategory}
              onChange={(event) => setFilterCategory(event.target.value)}
              className="p-2 border rounded-lg bg-gray-50 dark:bg-gray-900 dark:border-gray-700 outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300">
                  <th className="p-4 border-b dark:border-gray-600">Surah:Ayah</th>
                  <th className="p-4 border-b dark:border-gray-600">
                    Bangla Translation
                  </th>
                  <th className="p-4 border-b dark:border-gray-600">Category</th>
                  <th className="p-4 border-b dark:border-gray-600">Actions</th>
                </tr>
              </thead>
              <tbody>
                {listLoading && (
                  <tr>
                    <td colSpan="4" className="p-8 text-center">
                      Loading verses from database...
                    </td>
                  </tr>
                )}
                {listError && (
                  <tr>
                    <td colSpan="4" className="p-8 text-center text-red-500">
                      Error loading list: {listError}
                    </td>
                  </tr>
                )}
                {!listLoading &&
                  !listError &&
                  filteredVerses.map((verse) => (
                    <tr
                      key={verse.id}
                      className="border-b dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800/50 transition"
                    >
                      <td className="p-4 font-bold whitespace-nowrap align-top">
                        {verse.suraName}
                        <br />
                        <span className="text-sm font-normal text-gray-500">
                          ({verse.sura}:{verse.ayat})
                        </span>
                      </td>
                      <td className="p-4 text-sm text-gray-600 dark:text-gray-300 max-w-md leading-relaxed align-top">
                        {verse.bangla}
                      </td>
                      <td className="p-4 align-top">
                        {editingId === verse.id ? (
                          <div className="flex items-center gap-2">
                            <label htmlFor={`category-${verse.id}`} className="sr-only">
                              Category for {verse.suraName} {verse.sura}:{verse.ayat}
                            </label>
                            <select
                              id={`category-${verse.id}`}
                              value={editCategoryVal}
                              onChange={(event) =>
                                setEditCategoryVal(event.target.value)
                              }
                              className="p-1 border rounded text-sm bg-white dark:bg-gray-900 dark:border-gray-600"
                            >
                              {CATEGORY_LIST.map((category) => (
                                <option key={category} value={category}>
                                  {category}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => handleUpdateCategory(verse.id)}
                              aria-label="Save category"
                              className="text-green-600 hover:text-green-800"
                            >
                              <Check size={18} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              aria-label="Cancel category edit"
                              className="text-red-500 hover:text-red-700"
                            >
                              <X size={18} />
                            </button>
                          </div>
                        ) : (
                          <span className="bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400 text-xs font-semibold px-2.5 py-1 rounded whitespace-nowrap">
                            {verse.category}
                          </span>
                        )}
                      </td>
                      <td className="p-4 align-top">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(verse.id);
                              setEditCategoryVal(verse.category);
                            }}
                            aria-label="Edit category"
                            className="text-blue-500 hover:text-blue-700 w-8 h-8 flex items-center justify-center bg-blue-50 dark:bg-blue-900/20 rounded shrink-0 transition"
                          >
                            <Edit2 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(verse.id)}
                            aria-label="Delete verse"
                            className="text-red-500 hover:text-red-700 w-8 h-8 flex items-center justify-center bg-red-50 dark:bg-red-900/20 rounded shrink-0 transition"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                {!listLoading && !listError && filteredVerses.length === 0 && (
                  <tr>
                    <td colSpan="4" className="p-8 text-center text-gray-500">
                      No verses found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
