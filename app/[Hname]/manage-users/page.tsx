"use client";

import { useParams } from "next/navigation";
import { PageLayout } from "../../../components/page-layout";
import { ManageUsersPanel } from "../../../components/manage-users-panel";

export default function ManageUsersPage() {
  const params = useParams();
  const hname = decodeURIComponent((params?.Hname as string) ?? "");

  return (
    <PageLayout title="Manage Users">
      <div className="mx-auto max-w-6xl">
        <ManageUsersPanel hname={hname} />
      </div>
    </PageLayout>
  );
}
