# Exit Drill कैसे चलाएँ

**बिना install किए:** Release ZIP में `offline/exit-drill-offline.html` खोलो। Chrome या Edge में **Try sample audit** दबाओ। यह उदाहरण बनाया हुआ है, किसी असली Notion workspace की रिपोर्ट नहीं।

**अपने files के लिए:**
1. Notion workspace को **HTML ZIP** में export करो।
2. उसी export को Obsidian Importer से एक अलग vault में import करो।
3. Exit Drill में source ZIP और destination vault folder या ZIP चुनकर **Run comparison** दबाओ।

**रिपोर्ट:** Preserved = चुने गए check में मिला, Changed = नतीजा अलग, Missing = target में नहीं मिला, Unverified = इन files से तय नहीं हो पाया। किसी report को share करने से पहले नाम और paths देख लो। Tool में files upload नहीं होतीं।

**GitHub पर डालना हो:** ZIP से `exit-drill/` folder निकालो और उसका source नई repo में डालो। `npm ci`, `npm run dev` से developer version चलता है। टेस्ट और build का तरीका [README](README.md) में है।

**बिना build किए वेबसाइट host करनी हो:** Release ZIP में `exit-drill/` के बगल वाला `website/` पूरा static build है। उसे किसी static host पर उसके `assets/` folder के साथ रखो। GitHub repo में source के लिए `exit-drill/` के अंदर का content डालो, जिसमें hidden `.github/` folder भी है।
