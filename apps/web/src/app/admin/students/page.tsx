import { redirect } from "next/navigation";

// Students are now managed together with every other account.
export default function AdminStudentsPage() {
  redirect("/admin/users");
}
