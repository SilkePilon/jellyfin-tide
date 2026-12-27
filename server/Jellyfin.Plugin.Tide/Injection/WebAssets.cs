using System.Security.Cryptography;

namespace Jellyfin.Plugin.Tide.Injection;

/// <summary>The embedded web bundle and the version string its URLs carry.</summary>
public static class WebAssets
{
    private static readonly Lazy<string> LazyHash = new(ComputeHash);

    /// <summary>Gets a short hash over client.js and client.css: the same for every request, new with every changed bundle.</summary>
    public static string Hash => LazyHash.Value;

    /// <summary>Gets the ?v= value for client.js / client.css, e.g. "0.8.3-1a2b3c4d5e6f".</summary>
    public static string Version => $"{Plugin.Instance?.Version.ToString(3) ?? "0"}-{Hash}";

    public static Stream? Open(string relative) => typeof(WebAssets).Assembly.GetManifestResourceStream("Tide.Web/" + relative);

    private static string ComputeHash()
    {
        using var sha = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        foreach (var name in new[] { "client.js", "client.css" })
        {
            using var stream = Open(name);
            if (stream is null)
            {
                continue;
            }

            using var buffer = new MemoryStream();
            stream.CopyTo(buffer);
            sha.AppendData(buffer.ToArray());
        }

        return Convert.ToHexStringLower(sha.GetHashAndReset())[..12];
    }
}
