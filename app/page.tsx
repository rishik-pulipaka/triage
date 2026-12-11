import { getAllFeedback } from "@/lib/data";
import { Dashboard } from "@/components/dashboard";
import { SearchBar } from "@/components/search-bar";

// Server component: loads the dataset and hands it to the client dashboard.
export default function Home() {
  const items = getAllFeedback();
  return (
    <>
      <SearchBar />
      <Dashboard items={items} />
    </>
  );
}
