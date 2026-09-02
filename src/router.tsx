import { createBrowserRouter, createHashRouter, Outlet } from "react-router-dom";

import { AnalyticsTracker } from "@/components/layout/analytics-tracker";
import UserLayout from "@/layouts/user-layout";
import AssetsPage from "@/pages/assets";
import CanvasPage from "@/pages/canvas";
import CanvasProjectPage from "@/pages/canvas/project";
import ConfigPage from "@/pages/config";
import HomePage from "@/pages/home";
import ImagePage from "@/pages/image";
import NotFound from "@/pages/not-found";
import PromptsPage from "@/pages/prompts";
import VideoPage from "@/pages/video";
import WorkbenchPage from "@/pages/workbench";
import BatchPage from "@/pages/workbench/batch";
import ExpertsPage from "@/pages/workbench/experts";
import HistoryPage from "@/pages/history";

const routes = [
    {
        element: (
            <UserLayout>
                <AnalyticsTracker />
                <Outlet />
            </UserLayout>
        ),
        children: [
            { path: "/", element: <WorkbenchPage /> },
            { path: "/workbench", element: <WorkbenchPage /> },
            { path: "/batch", element: <BatchPage /> },
            { path: "/image", element: <ImagePage /> },
            { path: "/video", element: <VideoPage /> },
            { path: "/assets", element: <AssetsPage /> },
            { path: "/history", element: <HistoryPage /> },
            { path: "/prompts", element: <PromptsPage /> },
            { path: "/canvas", element: <CanvasPage /> },
            { path: "/canvas/:id", element: <CanvasProjectPage /> },
            { path: "/config", element: <ConfigPage /> },
            { path: "/experts", element: <ExpertsPage /> },
            { path: "/tasks", element: <ExpertsPage /> },
        ],
    },
    { path: "*", element: <NotFound /> },
];

// Electron loads the production bundle from file://. Hash routing keeps
// in-app navigation working on both Windows and macOS without a web server
// having to serve every deep-link path.
export const router = typeof window !== "undefined" && window.location.protocol === "file:" ? createHashRouter(routes) : createBrowserRouter(routes);
