# ArachNet (formerly NetArch-3D)

> **A GNN-Assisted, Spatially-Aware 3D Physical Network Design Platform for Constraint-Aware Enterprise LAN Planning**

**Status:** Active development · IERB ethics protocol submitted (pre-usability testing)

ArachNet evolves the original NetArch 3D network design concept into a research-driven, static, human-in-the-loop 3D physical network planning platform. Conventional 2D schematic tools (e.g., Cisco Packet Tracer, Microsoft Visio) evaluate distances across flat Euclidean planes and ignore vertical risers, ceiling plenums, and structural barriers—causing silent post-installation failures such as Category 5e/6/6A copper runs exceeding 100 meters and overcrowded conduits.

To bridge that gap, ArachNet ingests **hybrid 3D spatial inputs**—combining architectural CAD/BIM models (`.dwg`, `.dxf`, `.ifc`), optional manual pathway overrides for missing structural elements, and user-placed network devices—and discretizes them into a **Heterogeneous Spatial Graph**. Using Relational Graph Convolutional Networks (**R-GCN**) and Heterogeneous Graph Transformers (**HGT**) paired with a localized 3D $`A^*`$ path-repair fallback, the platform synthesizes code-compliant copper Ethernet routes, estimates material costs in Philippine Pesos (PHP), and verifies logical reachability through offline Layer 2/3 emulation.

---

## Core Concepts & Thesis Innovations

- **Hybrid Spatial Graph Formulation** ($`G = (V, E, X, Z)`$):
  - **Node Set** ($`V = V_{\text{device}} \cup V_{\text{junction}}`$):
    - $`V_{\text{device}}`$: User-placed active hardware endpoints—switches, routers, workstations/end devices, and PoE-powered devices (PoE-enabled switches, IP phones, IP cameras).
    - $`V_{\text{junction}}`$: Structural routing waypoints—conduit elbows, cable tray intersections, and vertical riser drops extracted from BIM/CAD geometry (`IfcFlowSegment` / `IfcFlowFitting`) or drawn manually.
  - **Edge Set** ($`E = E_{\text{conduit}} \subseteq (V_{\text{device}} \cup V_{\text{junction}}) \times V_{\text{junction}}`$):
    - Two typed relations: _device-to-junction access edges_ (via Euclidean nearest-neighbor snapping) and _junction-to-junction backbone edges_ (via mesh adjacency).
  - **Encoded Physical Features** ($`X, Z`$):
    - Device features: 3D coordinates ($`x, y, z`$), device type, port counts (1G copper, 10G fiber, PoE), signed PoE power budget, and bandwidth demand.
    - Junction features: 3D coordinates, junction type, tray/conduit cross-sectional capacity, and vertical riser flag.
    - Conduit edge features: true 3D Euclidean length ($`d_{ij}^{3D}`$), pathway type (PVC pipe, metallic tray, ladder rack), and max fill ratio ($`F_{ij}^{\max} \le 0.40`$).

- **Constrained Multi-Objective Optimization** ($`\mathcal{L}_{\text{total}}`$):
  Enforces physical engineering rules during training through differentiable penalty terms inspired by classical constrained optimization:

  $$
  \mathcal{L}_{\text{total}} =
  \lambda_1 \mathcal{L}_{\text{link}} +
  \lambda_2 \mathcal{L}_{\text{distance}} +
  \lambda_3 \mathcal{L}_{\text{capacity}} +
  \lambda_4 \mathcal{L}_{\text{poe}}
  $$
  - **Supervised Routing Loss** ($`\mathcal{L}_{\text{link}}`$): Binary cross-entropy over candidate conduit edges against optimal-path labels.
  - **IEEE 802.3 / ANSI/TIA-568.1-E Distance Limit** ($`\mathcal{L}_{\text{distance}}`$): Minimizes copper length with a quadratic penalty for runs exceeding the **100 m channel ceiling** (90 m permanent link + 10 m patch/equipment cords).
  - **NFPA 70 (NEC Chapter 9) Conduit Fill** ($`\mathcal{L}_{\text{capacity}}`$): Penalizes pathway bundles exceeding **40% cross-sectional fill** for 3 or more conductors (53% for 1 conductor; 31% for 2).
  - **IEEE 802.3bt PoE Switch Budget** ($`\mathcal{L}_{\text{poe}}`$): Keeps cumulative powered-device draw (Type 3 up to 60 W / Type 4 up to 90 W per PD) within switch power budgets (e.g., 370 W / 740 W).

- **Automated Path Repair Subsystem:**
  When a GNN-synthesized candidate route breaches a physical constraint (e.g., a run slightly over 100 m), a deterministic localized 3D $`A^*`$ fallback reroutes the cable or recommends inserting an intermediate distribution switch before re-evaluation.

- **Asymptotic Scaling Advantage (Evaluated Empirically):**
  Contrasts per-query deterministic search—worst-case $`O(b^{D_{\text{search}}})`$ and heap-optimized $`O(\lvert E \rvert + \lvert V \rvert \log \lvert V \rvert)`$—against a fixed-layer trained GNN forward pass of $`O(L \cdot (\lvert V \rvert + \lvert E \rvert) \cdot d_{\text{hidden}})`$, measuring wall-clock inference latency ($`t_{\text{infer}}`$) in milliseconds and speedup factor ($`t_{\text{exact}} / t_{\text{infer}}`$).

- **Dynamic Cost Analysis & Bill of Materials (BoM):**
  Extracts exact 3D obstacle-aware polyline cable lengths and multiplies them by user-supplied local unit prices (PHP per meter of Cat6A cable and PVC conduit) to produce auditable cost estimates without hardcoded pricing.

- **Offline Layer 2/3 Verification Engine:**
  Instantiates accepted physical layouts into an isolated, Cisco-compliant ES6 JavaScript emulation engine (with export to virtualized EVE-NG / GNS3 testbeds using Cisco C8000v/C9000v images and Catalyst 9300/9200 / ISR 4000/1941 device models) to verify VLAN isolation, CAM table learning, ARP resolution, and ICMP reachability prior to deployment.

---

## System Architecture

```text
           ┌────────────────────────────────────────────┐
           │     Hybrid 3D CAD/BIM & User Inputs        │
           │  • Architectural models (.dwg/.dxf/.ifc)   │
           │  • Manual conduit/riser/junction drawing   │
           │  • Manual device & logical link placement  │
           └──────────────────────┬─────────────────────┘
                                  │
                                  ▼
     ┌────────────────────────────────────────────────────────┐
     │              FRONTEND PRESENTATION TIER                │
     │   React JS  │  Three.js (r160) / WebGL  │  Electron    │
     │                                                        │
     │   • Mesh parsing (OpenIFCShell / Trimesh 4.1.8)        │
     │   • Interactive 3D viewport & device placement         │
     │   • Dynamic cost analysis & BoM UI (PHP)               │
     └────────────────────────────┬───────────────────────────┘
                                  │
                                  ▼
     ┌────────────────────────────────────────────────────────┐
     │                 DATA PREPARATION STAGE                 │
     │   • Heterogeneous Spatial Graph: G = (V, E, X, Z)      │
     │   • Euclidean nearest-neighbor snapping                │
     └────────────────────────────┬───────────────────────────┘
                                  │
                    WebSockets / REST API (FastAPI)
                                  │
                                  ▼
     ┌────────────────────────────────────────────────────────┐
     │                  AI OPTIMIZATION TIER                  │
     │ Python 3.10 │ PyTorch 2.2 │ PyG 2.5 │ NumPy / sklearn  │
     │                                                        │
     │   • R-GCN / HGT relational message passing             │
     │   • Loss terms: L_link, L_dist, L_capacity, L_poe      │
     └────────────────────────────┬───────────────────────────┘
                                  │
                                  ▼
     ┌────────────────────────────────────────────────────────┐
     │             PRIMARY CONSTRAINT DECISION GATE           │
     │  IEEE 802.3 (100 m) │ NFPA 70 (40% fill) │ PoE Budget  │
     └─────────────┬────────────────────────────┬─────────────┘
                   │ Fail                       │ Pass
                   ▼                            ▼
     ┌──────────────────────────┐  ┌──────────────────────────┐
     │   PATH REPAIR SUBSYSTEM  │  │  NETWORK EMULATION TIER  │
     │  • Localized 3D A*       │  │  ES6 JS L2/L3 Engine     │
     │    fallback rerouting    │  │  • 802.1Q VLAN, CAM,     │
     │  • Intermediate switch   │  │    STP state, ARP, ICMP  │
     │    insertion guidance    │  │  • Offline EVE-NG / GNS3 │
     └───────────────┬──────────┘  └────────────┬─────────────┘
                     │ (Re-evaluate)            │
                     └─► back to AI Tier        ▼
                                   ┌──────────────────────────┐
                                   │   VERIFIED OUTPUT & BoM  │
                                   │  • 3D compliant layout   │
                                   │  • Compliance & L2/3 logs│
                                   │  • PHP BoM & cost est.   │
                                   └──────────────────────────┘
```

### Primary Workflow (Use Cases)

1. **UC-01 Import Structural Mesh:** Ingest `.dwg`, `.dxf`, or `.ifc` blueprints into simplified Three.js scene geometry.
2. **UC-02 Draw Manual Cable Pathways** _(optional extension)_: Sketch missing conduits, risers, and junctions directly in the 3D viewport when absent from imported BIM/CAD files.
3. **UC-03 Place Network Devices:** Place switches, routers, workstations, IP phones, and IP cameras onto validated 3D surfaces.
4. **UC-04 Define Logical Topology Connections:** Manually specify device-to-device logical links (the system does not choose the logical topology).
5. **UC-05 Execute GNN Physical Cable Routing** _(includes Path Repair)_: Build the heterogeneous spatial graph, run R-GCN/HGT inference, and apply localized 3D $`A^*`$ repair or intermediate switch recommendations on violating runs.
6. **UC-06 Run Layer 2/3 Functional Verification** _(includes Reachability Testing)_: Verify frame switching, 802.1Q VLAN isolation, ARP resolution, and ICMP connectivity in the offline emulation engine.

---

## Tech Stack & Hardware Environment

### Software Environment

| Category         | Item                          | Version / Role                                               |
| :--------------- | :---------------------------- | :----------------------------------------------------------- |
| Operating System | Ubuntu / Windows              | Ubuntu 22.04.4 LTS (64-bit) / Windows 11                     |
| Python Runtime   | Python                        | `3.10.12` — PyTorch Geometric, FastAPI, NumPy, Scikit-learn  |
| JS Runtime       | Node.js / ES6 JavaScript      | `v18.x` — Electron desktop shell, rendering, L2/L3 emulation |
| ML Framework     | PyTorch / PyTorch Geometric   | `2.2.1` / `2.5.2` — R-GCN & HGT message passing              |
| Rendering Engine | Three.js (+ React JS / WebGL) | `r160` — 3D viewport & raycasting                            |
| Geometry Parsing | OpenIFCShell / Trimesh        | `4.1.8` — CAD/BIM to mesh conversion                         |
| Virtual Testbed  | EVE-NG / GNS3                 | Offline Layer 2/3 verification (Cisco C8000v/C9000v)         |

### Reference Hardware Configurations

| Tier                             | CPU                             | GPU                                 | RAM        |
| :------------------------------- | :------------------------------ | :---------------------------------- | :--------- |
| Training & Benchmark Workstation | Intel Core i5-13500HX (14C/20T) | NVIDIA RTX 4050 Laptop (6 GB GDDR6) | 16 GB DDR5 |
| Mid-Range Client Testbed         | Intel Core i7-7700HQ            | NVIDIA GTX 1050 (4 GB VRAM)         | 16 GB DDR4 |
| Constrained Edge Client          | Intel Core i5-1135G7 (4C/8T)    | Integrated Intel Iris Xe            | 8 GB DDR4  |

---

## Setup & Installation (Coming Soon)

Full setup, dataset preprocessing, and GNN inference launch instructions will be added as the frontend–backend IPC pipeline stabilizes. Current prerequisites match the table above (`Node.js v18.x+`, `Python 3.10.12+`, and a CUDA-capable NVIDIA GPU recommended for training/benchmarking).

---

## Scope & Delimitations

- **Greenfield installations only:** Plans new structured cabling inside buildings with existing CAD/BIM blueprints; excludes retrofitting, reverse-engineering pre-installed wiring, and live troubleshooting.
- **Copper Ethernet media only:** Covers twisted-pair Cat5e, Cat6, and Cat6A under the IEEE 802.3 100 m rule; excludes fiber-optic backbone links, coaxial systems, and fieldbus cabling. _(Note: the current prototype UI still handles matching fiber ports separately—see Current Components.)_
- **No WLAN / RF modeling:** Does not simulate wireless access point coverage, RF attenuation, or signal heatmaps.
- **Static geometry & offline verification:** Treats building walls, slabs, and shafts as fixed obstacles (ignoring furniture/occupancy shifts) and executes Layer 2/3 checks solely in isolated offline testbeds—no live enterprise telemetry or hardware polling.
- **Manual logical topology & L1–L2 focus:** Users select the logical topology (e.g., star, bus, ring); dynamic Layer 3 routing protocols (OSPF, BGP), packet queueing, and traffic congestion are out of scope.
- **Optional micro-testbed:** A single-room campus hardware calibration testbed for physical copper distance/latency measurements is optional and subject to lab availability.

---

## Empirical Evaluation & Methodology

ArachNet follows a hybrid **Design Science Research Methodology (DSRM)** and **Quantitative Experimental / Benchmarking** design across **36 multi-floor CAD/BIM layouts** (2–10 stories, `.dwg`/`.dxf`/`.ifc`, sourced from open-access repositories such as Autodesk Sample BIM Projects and buildingSMART OpenBIM):

| Stratification Tier | Layouts | Floors | Structural Nodes |
| :------------------ | :-----: | :----: | :--------------: |
| Small Commercial    |   12    |   3    |      50–150      |
| Medium Enterprise   |   15    |  4–6   |     151–500      |
| Large Institutional |    9    |  7–10  |    501–1,500+    |

- **Partitioning & Validation:** 5-fold floorplan-level **spatial cross-validation** (all augmented scenarios stay grouped with their source blueprint to prevent data leakage), plus boundary edge-case scenarios near 100 m, 40% fill, and PoE limits.
- **Baselines (matched floorplans, devices & constraints):**
  1. Flat **2D Euclidean** planning (conventional schematic baseline)
  2. Classical **Dijkstra** shortest-path search
  3. Modified **3D** $`A^*`$ heuristic search (Choi et al., 2022)
- **Statistical Test:** Paired **Wilcoxon Signed-Rank Test** ($`\alpha = 0.05`$) across the three core routing KPIs.

### Key Performance Indicators (Core KPIs)

| KPI       | Metric                                                                                  | Description                                                                                               |
| :-------- | :-------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| **KPI 1** | Distance Violation Reduction Rate ($`\Delta R_{\text{dist}}`$)                          | % reduction in copper runs exceeding 100 m vs. flat 2D Euclidean planning                                 |
| **KPI 2** | Cabling Savings & Local Cost Differential ($`L_{\text{saved}}, \Delta C_{\text{PHP}}`$) | Linear meters saved and PHP material cost delta based on local vendor rates                               |
| **KPI 3** | GNN Inference Latency ($`t_{\text{infer}}`$) & Speedup Factor                           | Forward-pass wall-clock time (ms) and $`t_{\text{exact}} / t_{\text{infer}}`$ vs. deterministic 3D search |

### Supporting Verification & Usability Metrics

- **Physical Compliance:** Conduit Fill Violation Rate ($`R_{\text{fill}}`$, 40% ceiling).
- **Emulated Testbed Verification:** Packet Delivery Ratio (PDR), 802.1Q VLAN Isolation Accuracy ($`A_{\text{VLAN}}`$), and Mean End-to-End Latency ($`\overline{t}_{e2e}`$).
- **Rendering Performance:** Viewport Render Frame Rate (FPS) and WebGL/Node.js/GPU profiling (10 warm-up passes, PyTorch Profiler + CUDA Event Timers, `performance.now()`, `process.memoryUsage()`, NVTOP/GPU-Z).
- **Application Usability:** **ISO/IEC 25010**-aligned System Usability Scale (**SUS**) survey with **10–15 adult IT practitioners** (Network Engineers, Network Administrators, Enterprise IT Architects, Systems Integrators), analyzed via descriptive statistics (mean, standard deviation, composite SUS score).

---

## Implementation Status & Current Components

> **Roadmap vs. Current Code:** BIM/IFC junction extraction, manual viewport pathway drawing, FastAPI/PyG R-GCN & HGT inference, automated $`A^*`$ path repair, dynamic PHP BoM calculation, and EVE-NG/GNS3 export are part of the target thesis architecture currently in active development. The sections below describe what is **already implemented** in the repository.

### Wired Connectivity and Route Planning

The current UI uses `NetworkManager` for physical Ethernet port occupancy, speed/duplex negotiation, interface line state, and link up/down behavior. A connection stores two independent route measurements:

- **Logical mode** draws topology edges in abstract graph coordinates. **Physical mode** draws the flat, straight-line floorplan baseline. The demo floorplan is calibrated at 50 pixels per meter; imported plans need their own scale.
- **CAD and Interactive modes** draw the 3D route from a structural junction graph. The current deterministic $`A^*`$ baseline snaps endpoints to their nearest junction and routes across tray/conduit/riser segments. It tracks 3D length and reserves conduit cross-section against the 40% fill ceiling.

The structural graph is demo fixture data, not extracted BIM geometry. The route is a deterministic research baseline, not a trained GNN result. BIM junction extraction, project-specific plan calibration, and GNN inference are upcoming integration steps. Optical links use matching fiber ports and are excluded from the copper 100-meter channel check.

### Device Configuration and Connectivity Simulation

The Properties panel's **Configure device** dialog writes settings to the same networking devices used by packet forwarding:

- Ethernet interfaces accept IPv4 CIDR addresses and an on-link default gateway. Duplicate addresses and off-link gateways are rejected.
- Switches accept VLAN definitions, access/trunk port assignments, native and allowed VLANs, and an STP bridge priority. VLAN rules are enforced by the 802.1Q switching engine; bridge priority participates in root elections when BPDUs are received.
- Routers accept static routes, which are installed in the RIB/FIB. Connected routes continue to be derived from operational addressed interfaces.
- The ICMP ping tool sends echo requests through the configured interfaces, links, VLANs, ARP, and router forwarding pipeline. It reports echo replies, router-generated time-exceeded/destination-unreachable responses, source interface/no-route failures, or timeouts when no response returns.

Ping is a synchronous deterministic simulation: a timeout means the traversal produced no ICMP response, not that a configurable wall-clock timer expired. The displayed reply time measures local emulator execution and is not modeled wire latency. STP priority is configurable, but periodic BPDU generation and timer-driven STP convergence are not yet simulated. Legacy dialogs (NAT, OSPF, ACL, DHCP, and management services) are hidden as active configuration because those behaviors are not implemented in the L2/L3 engine.

---

## Research Context, Ethics & Team

Originally built as **NetArch** for our Software Engineering course, ArachNet is now developed as an undergraduate Computer Science thesis at **Centro Escolar University – Makati** (Department of Computer Science and Information Technology), titled:

> _Evaluation of Graph Neural Network-Assisted Design Optimization for 3D Constraint-Aware Enterprise LAN Planning_

- **Data Privacy & Ethics:** Complies with Republic Act No. 10173 (Data Privacy Act of 2012). All building models are open-access/anonymized, usability responses are de-identified (`P01`–`P15`), and raw data files are deleted after final thesis defense and institutional clearance.
- **Theoretical Anchors:** Design Science Research Methodology (Peffers et al., 2007), Relational Graph Neural Networks (Schlichtkrull et al., 2018; Hu et al., 2020), State-Space Search Complexity (Hart et al., 1968; Cormen et al., 2022), and Penalty-Based Constrained Optimization (Nocedal & Wright, 2006).

**Proponents (Level 4 BSCS):**

- Lao, John Dray B.
- Paradero, Shairra Marrie D. _(Project Manager)_
- Reyes, El Ruth Bethel
- Rumalay, Vince Aivan P.
- Zaño, Lhay Ann B. _(Principal Investigator)_

**Research Adviser:** Engr. Ma. Christina A. Florentino
