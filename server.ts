import express from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";

// Define __dirname in ES module style
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// SVG-based placeholders for initially seeded database items
const SEED_DEFECT_SVG = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' width='100' height='100'><rect width='100' height='100' fill='%23fee2e2'/><path d='M30 40 L70 60 M70 40 L30 60' stroke='%23ef4444' stroke-width='6' stroke-linecap='round'/><circle cx='50' cy='50' r='10' fill='none' stroke='%23ef4444' stroke-width='4'/></svg>";
const SEED_SOLUTION_SVG = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' width='100' height='100'><rect width='100' height='100' fill='%23dcfce7'/><path d='M30 50 L45 65 L70 35' fill='none' stroke='%2322c55e' stroke-width='6' stroke-linecap='round' stroke-linejoin='round'/></svg>";

const DEFAULT_PROFILE = {
  name: "Lt Commander S. Rahman",
  designation: "Senior Marine Engineer Officer",
  avatar: ""
};

interface DbSchema {
  account: {
    name: string;
    designation: string;
    avatar: string;
  };
  defects: {
    id: string;
    shipName: string;
    location: string;
    defectDate: string;
    defectImage: string;
    solutionDate?: string;
    solutionImage?: string;
    defectDesc: string;
    solutionDesc: string;
    createdAt: string;
    createdBy: {
      name: string;
      designation: string;
      avatar: string;
    };
  }[];
}

const DB_DIR = process.env.VERCEL
  ? "/tmp"
  : (process.env.DB_DIR || path.join(process.cwd(), "data"));
const DB_FILE = path.join(DB_DIR, "db.json");

// Ensure local database directory and file exist (for fallback)
function initLocalDatabase(): DbSchema {
  if (!fs.existsSync(DB_DIR)) {
    try {
      fs.mkdirSync(DB_DIR, { recursive: true });
    } catch (e) {
      console.warn("Could not create local DB directory (it might be a read-only environment):", e);
    }
  }

  if (fs.existsSync(DB_FILE)) {
    try {
      const content = fs.readFileSync(DB_FILE, "utf-8");
      return JSON.parse(content) as DbSchema;
    } catch (e) {
      console.error("Failed to parse local DB json, creating backup and starting fresh", e);
    }
  }

  const defaultDb: DbSchema = {
    account: DEFAULT_PROFILE,
    defects: [
      {
        id: "DEF-1001",
        shipName: "BNS Bangabandhu",
        location: "Main Engine",
        defectDate: "2026-05-12",
        defectImage: SEED_DEFECT_SVG,
        solutionDate: "2026-05-15",
        solutionImage: SEED_SOLUTION_SVG,
        defectDesc: "Lube oil pressure drops significantly when engine RPM exceeds 1800. Suspected minor leakage in secondary pump gasket or clogged oil feed pipe.",
        solutionDesc: "Dismantled secondary lube oil pump housing, cleaned filters, replaced worn gasket with standard issue BN marine spare, tested at full load with stable lube oil pressure.",
        createdAt: new Date().toISOString(),
        createdBy: DEFAULT_PROFILE
      },
      {
        id: "DEF-1002",
        shipName: "BNS Somudra Joy",
        location: "DG-1",
        defectDate: "2026-05-20",
        defectImage: SEED_DEFECT_SVG,
        solutionDate: "2026-05-22",
        solutionImage: SEED_SOLUTION_SVG,
        defectDesc: "Exhaust gas temperature showing mismatch sensor values in Diesel Generator #1. Temp spike reported near Cylinder No. 4.",
        solutionDesc: "Inspected fuel injector nozzle assembly on Cylinder 4. Replaced malfunctioning fuel nozzle and thermocouple terminal sensor, calibrated injector spray profile.",
        createdAt: new Date().toISOString(),
        createdBy: DEFAULT_PROFILE
      },
      {
        id: "DEF-1003",
        shipName: "BNS Bijoy",
        location: "DG-2",
        defectDate: "2026-05-28",
        defectImage: SEED_DEFECT_SVG,
        solutionDate: "",
        solutionImage: "",
        defectDesc: "Abnormal high-frequency vibration during DG-2 coupled shaft synchronization. Preliminary diagnostics point to mounting bolt structural fatigue or misalignment.",
        solutionDesc: "",
        createdAt: new Date().toISOString(),
        createdBy: DEFAULT_PROFILE
      }
    ]
  };

  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(defaultDb, null, 2), "utf-8");
  } catch (e) {
    console.warn("Could not write initial default DB file to disk:", e);
  }
  return defaultDb;
}

const dbData = initLocalDatabase();

function saveLocalDatabase() {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(dbData, null, 2), "utf-8");
  } catch (e) {
    console.warn("Could not write DB updates to disk (updates will remain in memory for this session):", e);
  }
}

// Supabase Connection Settings
const SUPABASE_URL = (process.env.SUPABASE_URL || "").trim().replace(/\/rest\/v1\/?$/, "");
const SUPABASE_KEY = (process.env.SUPABASE_ANON_KEY || "").trim();

let supabase: any = null;
let isSupabaseActive = false;

if (SUPABASE_URL && SUPABASE_KEY) {
  try {
    supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        persistSession: false
      }
    });
  } catch (err) {
    console.error("Failed to initialize Supabase client:", err);
  }
}

// Check connection on boot to decide if we activate direct Supabase workflows
async function testSupabaseConnection() {
  if (!supabase) {
    console.log("Supabase details not yet configured on environment. Running on local filesystem engine.");
    isSupabaseActive = false;
    return;
  }
  try {
    const { data, error } = await supabase.from("defects").select("id").limit(1);
    if (error) {
      console.warn("Supabase active check: defects table not found or missing credentials: " + error.message);
      isSupabaseActive = false;
    } else {
      console.log("Supabase active integration is successfully synced with Cloud DB!");
      isSupabaseActive = true;
      await seedSupabaseIfNeeded();
    }
  } catch (err: any) {
    console.warn("Supabase connection check threw: ", err?.message || err);
    isSupabaseActive = false;
  }
}

// Automatically seed Supabase tables if they are active but empty
async function seedSupabaseIfNeeded() {
  if (!supabase) return;
  try {
    const { count, error } = await supabase.from("defects").select("*", { count: "exact", head: true });
    if (!error && count === 0) {
      console.log("Supabase defects table has 0 records. Seeding default items...");
      const seeds = [
        {
          id: "DEF-1001",
          ship_name: "BNS Bangabandhu",
          location: "Main Engine",
          defect_date: "2026-05-12",
          defect_image: SEED_DEFECT_SVG,
          solution_date: "2026-05-15",
          solution_image: SEED_SOLUTION_SVG,
          defect_desc: "Lube oil pressure drops significantly when engine RPM exceeds 1800. Suspected minor leakage in secondary pump gasket or clogged oil feed pipe.",
          solution_desc: "Dismantled secondary lube oil pump housing, cleaned filters, replaced worn gasket with standard issue BN marine spare, tested at full load with stable lube oil pressure.",
          created_at: new Date().toISOString(),
          created_by: DEFAULT_PROFILE
        },
        {
          id: "DEF-1002",
          ship_name: "BNS Somudra Joy",
          location: "DG-1",
          defect_date: "2026-05-20",
          defect_image: SEED_DEFECT_SVG,
          solution_date: "2026-05-22",
          solution_image: SEED_SOLUTION_SVG,
          defect_desc: "Exhaust gas temperature showing mismatch sensor values in Diesel Generator #1. Temp spike reported near Cylinder No. 4.",
          solution_desc: "Inspected fuel injector nozzle assembly on Cylinder 4. Replaced malfunctioning fuel nozzle and thermocouple terminal sensor, calibrated injector spray profile.",
          created_at: new Date().toISOString(),
          created_by: DEFAULT_PROFILE
        },
        {
          id: "DEF-1003",
          ship_name: "BNS Bijoy",
          location: "DG-2",
          defect_date: "2026-05-28",
          defect_image: SEED_DEFECT_SVG,
          solution_date: "",
          solution_image: "",
          defect_desc: "Abnormal high-frequency vibration during DG-2 coupled shaft synchronization. Preliminary diagnostics point to mounting bolt structural fatigue or misalignment.",
          solution_desc: "",
          created_at: new Date().toISOString(),
          created_by: DEFAULT_PROFILE
        }
      ];

      const { error: insertErr } = await supabase.from("defects").insert(seeds);
      if (insertErr) {
        console.error("Failed to seed items into Supabase:", insertErr);
      } else {
        console.log("Successfully seeded 3 items in Supabase defects table.");
      }
    }
  } catch (err) {
    console.error("Error running seed checks in Supabase:", err);
  }
}

const app = express();

// 100kb is too small for uploading base64 images; configure to 50mb
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // ==================== REST API ENDPOINTS ====================

  // Check Supabase connection state and get instructions
  app.get("/api/db-status", async (req, res) => {
    let supabaseStatus = "Disconnected";
    let supabaseError = "";
    let supabaseCount = 0;
    
    if (supabase) {
      try {
        const { count, error } = await supabase.from("defects").select("id", { count: "exact", head: true });
        if (error) {
          supabaseStatus = "Tables missing / SQL needed";
          supabaseError = error.message;
          isSupabaseActive = false;
        } else {
          supabaseStatus = "Synced & Connected";
          supabaseCount = count || 0;
          isSupabaseActive = true;
        }
      } catch (err: any) {
        supabaseStatus = "Offline";
        supabaseError = err.message || String(err);
        isSupabaseActive = false;
      }
    } else {
      supabaseStatus = "Config Missing";
    }

    const matchProj = SUPABASE_URL.match(/https?:\/\/([^.]+)\.supabase\./i);
    const resolvedProjectId = matchProj ? matchProj[1] : (SUPABASE_URL ? "custom" : "none");

    res.json({
      supabaseActive: isSupabaseActive,
      supabaseStatus,
      supabaseError,
      supabaseCount,
      localCount: dbData.defects.length,
      url: SUPABASE_URL,
      projectId: resolvedProjectId,
      sqlScript: `-- Supabase database initial setup and default seeds script

-- 1. Create Profiles table
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  designation TEXT NOT NULL,
  avatar TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Create Defects table
CREATE TABLE IF NOT EXISTS defects (
  id TEXT PRIMARY KEY,
  ship_name TEXT NOT NULL,
  location TEXT NOT NULL,
  defect_date TEXT NOT NULL,
  defect_image TEXT,
  solution_date TEXT,
  solution_image TEXT,
  defect_desc TEXT NOT NULL,
  solution_desc TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  created_by JSONB
);

-- 3. Enable RLS and setup permissive policies
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE defects ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read defects" ON defects;
DROP POLICY IF EXISTS "Allow public insert defects" ON defects;
DROP POLICY IF EXISTS "Allow public update defects" ON defects;
CREATE POLICY "Allow public read defects" ON defects FOR SELECT USING (true);
CREATE POLICY "Allow public insert defects" ON defects FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update defects" ON defects FOR UPDATE USING (true);

DROP POLICY IF EXISTS "Allow public read profiles" ON profiles;
DROP POLICY IF EXISTS "Allow public insert profiles" ON profiles;
DROP POLICY IF EXISTS "Allow public update profiles" ON profiles;
CREATE POLICY "Allow public read profiles" ON profiles FOR SELECT USING (true);
CREATE POLICY "Allow public insert profiles" ON profiles FOR INSERT WITH CHECK (true);
CREATE POLICY "Allow public update profiles" ON profiles FOR UPDATE USING (true);

-- 4. Insert Default profile and Default Defects (Seeding tables)
INSERT INTO profiles (id, name, designation, avatar)
VALUES (
  'current_profile',
  'Lt Commander S. Rahman',
  'Senior Marine Engineer Officer',
  ''
) ON CONFLICT (id) DO NOTHING;

INSERT INTO defects (id, ship_name, location, defect_date, defect_image, solution_date, solution_image, defect_desc, solution_desc, created_by)
VALUES 
(
  'DEF-1001',
  'BNS Bangabandhu',
  'Main Engine',
  '2026-05-12',
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" fill="%23fee2e2"/><path d="M30 40 L70 60 M70 40 L30 60" stroke="%23ef4444" stroke-width="6" stroke-linecap="round"/><circle cx="50" cy="50" r="10" fill="none" stroke="%23ef4444" stroke-width="4"/></svg>',
  '2026-05-15',
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" fill="%23dcfce7"/><path d="M30 50 L45 65 L70 35" fill="none" stroke="%2322c55e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  'Lube oil pressure drops significantly when engine RPM exceeds 1800. Suspected minor leakage in secondary pump gasket or clogged oil feed pipe.',
  'Dismantled secondary lube oil pump housing, cleaned filters, replaced worn gasket with standard issue BN marine spare, tested at full load with stable lube oil pressure.',
  '{"name": "Lt Commander S. Rahman", "designation": "Senior Marine Engineer Officer", "avatar": ""}'
),
(
  'DEF-1002',
  'BNS Somudra Joy',
  'DG-1',
  '2026-05-20',
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" fill="%23fee2e2"/><path d="M30 40 L70 60 M70 40 L30 60" stroke="%23ef4444" stroke-width="6" stroke-linecap="round"/><circle cx="50" cy="50" r="10" fill="none" stroke="%23ef4444" stroke-width="4"/></svg>',
  '2026-05-22',
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" fill="%23dcfce7"/><path d="M30 50 L45 65 L70 35" fill="none" stroke="%2322c55e" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  'Exhaust gas temperature showing mismatch sensor values in Diesel Generator #1. Temp spike reported near Cylinder No. 4.',
  'Inspected fuel injector nozzle assembly on Cylinder 4. Replaced malfunctioning fuel nozzle and thermocouple terminal terminal, calibrated injector spray profile.',
  '{"name": "Lt Commander S. Rahman", "designation": "Senior Marine Engineer Officer", "avatar": ""}'
),
(
  'DEF-1003',
  'BNS Bijoy',
  'DG-2',
  '2026-05-28',
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" fill="%23fee2e2"/><path d="M30 40 L70 60 M70 40 L30 60" stroke="%23ef4444" stroke-width="6" stroke-linecap="round"/><circle cx="50" cy="50" r="10" fill="none" stroke="%23ef4444" stroke-width="4"/></svg>',
  '',
  '',
  'Abnormal high-frequency vibration during DG-2 coupled shaft synchronization. Preliminary diagnostics point to mounting bolt structural fatigue or misalignment.',
  '',
  '{"name": "Lt Commander S. Rahman", "designation": "Senior Marine Engineer Officer", "avatar": ""}'
) ON CONFLICT (id) DO NOTHING;
`
    });
  });

  // Get active account info
  app.get("/api/account", async (req, res) => {
    if (isSupabaseActive && supabase) {
      try {
        const { data, error } = await supabase.from("profiles").select("*").eq("id", "current_profile").single();
        if (!error && data) {
          return res.json({
            name: data.name,
            designation: data.designation,
            avatar: data.avatar || ""
          });
        } else {
          // If profile row doesn't exist yet, insert local info and return
          const p = dbData.account || DEFAULT_PROFILE;
          await supabase.from("profiles").upsert({
            id: "current_profile",
            name: p.name,
            designation: p.designation,
            avatar: p.avatar || ""
          });
          return res.json(p);
        }
      } catch (err) {
        console.warn("Read account from Supabase failed, fallback to local:", err);
      }
    }
    res.json(dbData.account || DEFAULT_PROFILE);
  });

  // Create or Update user account profile
  app.post("/api/account", async (req, res) => {
    const { name, designation, avatar } = req.body;
    if (!name || !designation) {
      return res.status(400).json({ error: "Name and designation are required." });
    }

    const payload = {
      name: String(name).trim(),
      designation: String(designation).trim(),
      avatar: avatar || ""
    };

    // Always keep local in sync
    dbData.account = payload;
    saveLocalDatabase();

    if (isSupabaseActive && supabase) {
      try {
        const { error } = await supabase.from("profiles").upsert({
          id: "current_profile",
          name: payload.name,
          designation: payload.designation,
          avatar: payload.avatar,
          updated_at: new Date().toISOString()
        });
        if (error) {
          console.error("Supabase profile save error:", error);
          return res.status(500).json({ error: "Failed to sync profile to Supabase: " + error.message });
        }
      } catch (err: any) {
        return res.status(500).json({ error: "Failed to connect to Supabase: " + (err.message || err) });
      }
    }

    res.json({ success: true, account: payload });
  });

  // Get and filter defect items
  app.get("/api/defects", async (req, res) => {
    const { shipName, location, fromDate, toDate } = req.query;

    if (isSupabaseActive && supabase) {
      try {
        let query = supabase.from("defects").select("*");

        if (shipName) {
          query = query.ilike("ship_name", `%${shipName}%`);
        }
        if (location && location !== "all") {
          query = query.eq("location", location);
        }
        if (fromDate) {
          query = query.gte("defect_date", fromDate);
        }
        if (toDate) {
          query = query.lte("defect_date", toDate);
        }

        // Descending order of defect_date
        query = query.order("defect_date", { ascending: false });

        const { data, error } = await query;
        if (!error && data) {
          const mapped = data.map((d: any) => ({
            id: d.id,
            shipName: d.ship_name,
            location: d.location,
            defectDate: d.defect_date,
            defectImage: d.defect_image || "",
            solutionDate: d.solution_date || "",
            solutionImage: d.solution_image || "",
            defectDesc: d.defect_desc,
            solutionDesc: d.solution_desc || "",
            createdAt: d.created_at,
            createdBy: d.created_by || DEFAULT_PROFILE
          }));
          return res.json(mapped);
        } else {
          console.warn("Supabase query error, fallback to local:", error.message);
        }
      } catch (err) {
        console.warn("Supabase query exceptions, fallback to local:", err);
      }
    }

    // Local Fallback Filter Logic
    let list = [...dbData.defects];

    if (shipName) {
      list = list.filter(d => d.shipName.toLowerCase().includes(String(shipName).toLowerCase()));
    }
    if (location && location !== "all") {
      list = list.filter(d => d.location.toLowerCase() === String(location).toLowerCase());
    }
    if (fromDate) {
      const from = new Date(String(fromDate));
      list = list.filter(d => new Date(d.defectDate) >= from);
    }
    if (toDate) {
      const to = new Date(String(toDate));
      list = list.filter(d => new Date(d.defectDate) <= to);
    }

    list.sort((a, b) => new Date(b.defectDate).getTime() - new Date(a.defectDate).getTime());
    res.json(list);
  });

  // Insert a new defect record
  app.post("/api/defects", async (req, res) => {
    const {
      shipName,
      location,
      defectDate,
      defectImage,
      solutionDate,
      solutionImage,
      defectDesc,
      solutionDesc
    } = req.body;

    if (!shipName || !location || !defectDate || !defectDesc) {
      return res.status(400).json({ error: "Missing required fields (Ship's Name, Location, Defect Date, Defect Description)." });
    }

    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const newId = `DEF-${Date.now().toString().slice(-4)}${randomSuffix}`;

    // Load creator signature
    let activeProfile = dbData.account || DEFAULT_PROFILE;
    if (isSupabaseActive && supabase) {
      try {
        const { data } = await supabase.from("profiles").select("*").eq("id", "current_profile").single();
        if (data) {
          activeProfile = {
            name: data.name,
            designation: data.designation,
            avatar: data.avatar || ""
          };
        }
      } catch (e) {
        // use local profile fallback
      }
    }

    const newDefect = {
      id: newId,
      shipName: String(shipName),
      location: String(location),
      defectDate: String(defectDate),
      defectImage: defectImage || "",
      solutionDate: solutionDate || "",
      solutionImage: solutionImage || "",
      defectDesc: String(defectDesc).trim(),
      solutionDesc: (solutionDesc || "").trim(),
      createdAt: new Date().toISOString(),
      createdBy: activeProfile
    };

    // Save and cache to local backup database in parallel
    dbData.defects.unshift(newDefect);
    saveLocalDatabase();

    if (isSupabaseActive && supabase) {
      try {
        const { error } = await supabase.from("defects").insert({
          id: newDefect.id,
          ship_name: newDefect.shipName,
          location: newDefect.location,
          defect_date: newDefect.defectDate,
          defect_image: newDefect.defectImage,
          solution_date: newDefect.solutionDate,
          solution_image: newDefect.solutionImage,
          defect_desc: newDefect.defectDesc,
          solution_desc: newDefect.solutionDesc,
          created_at: newDefect.createdAt,
          created_by: newDefect.createdBy
        });
        if (error) {
          console.error("Failed to insert into Supabase:", error);
          return res.status(500).json({ error: "Supabase insert error: " + error.message });
        }
      } catch (err: any) {
        return res.status(500).json({ error: "Supabase insert failure: " + (err.message || err) });
      }
    }

    res.status(201).json({ success: true, defect: newDefect });
  });

  // Run async connection checker on start
  testSupabaseConnection();

  // Export app for Vercel Serverless Function entrypoint
  export default app;

  // ==================== VITE CLIENT INTEGRATION ====================

  if (!process.env.VERCEL) {
    const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

    const startLocalServer = async () => {
      if (process.env.NODE_ENV !== "production") {
        const { createServer: createViteServer } = await import("vite");
        const vite = await createViteServer({
          server: { middlewareMode: true },
          appType: "spa",
        });
        app.use(vite.middlewares);
      } else {
        // Serving in production mode
        const distPath = path.join(process.cwd(), "dist");
        app.use(express.static(distPath));
        app.get("*", (req, res) => {
          res.sendFile(path.join(distPath, "index.html"));
        });
      }

      app.listen(PORT, "0.0.0.0", () => {
        console.log(`[BANGLADESH NAVY DEFECT TRACKER SERVER] Running on port ${PORT}`);
      });
    };

    startLocalServer();
  }
