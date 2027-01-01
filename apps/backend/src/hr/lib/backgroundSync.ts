// 뒤에서 스스로 고쳐 쓰는 일(썸네일, 노션 로고·아이콘, 프로필 사진)은 운영 서버만 한다.
// staging·preview 리비전은 운영 DB·Notion을 같이 쓰는데 코드가 운영보다 낡거나 앞설 수 있다.
// 낡은 staging이 옛 모양 썸네일로 덮어써 ghsnu.com에 그대로 나간 일이 있었다(2027-01-02).
// PREVIEW_REVISION은 배포할 때 정한다(.github/workflows/deploy-backend.yml).
export const canSyncInBackground = () => process.env.PREVIEW_REVISION !== "1";
